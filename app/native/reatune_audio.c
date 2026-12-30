/* ReaTune audio engine: miniaudio playback + spectral envelope analysis.
 * Flat C API consumed by Blood FFI. One engine, a growable track list.
 *
 * Envelope: mono 22050 Hz analysis, FFT 2048, hop 1024 (~21.5 windows/sec),
 * 24 log-spaced magnitude bands 40 Hz..Nyquist, normalized to [0,1] by the
 * track's global max. Stored interleaved: env[win * REA_BANDS + band].
 */
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define REA_BANDS 24
#define REA_FFT_N 2048
#define REA_ANALYSIS_RATE 22050u
#define REA_MAX_ANALYZE_SECONDS 360.0

typedef struct {
    ma_sound *sound;      /* owned */
    char *path;           /* owned utf-8 */
    double duration_s;
    float *env;           /* owned, env_windows * REA_BANDS */
    ma_uint32 env_windows;
    ma_uint32 env_cap;
} ReaTrack;

struct ReaTuneAudio {
    ma_engine engine;
    ma_uint32 sample_rate;
    ReaTrack *tracks;
    int count;
    int cap;
    int current;          /* index of sounding track, -1 none */
    float volume;
};

typedef struct ReaTuneAudio ReaTuneAudio;

/* ---------------- FFT (iterative radix-2, power of two N) ---------------- */

static void rea_fft(float *re, float *im, int n) {
    /* bit reversal */
    for (int i = 1, j = 0; i < n; i++) {
        int bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            float t = re[i]; re[i] = re[j]; re[j] = t;
            t = im[i]; im[i] = im[j]; im[j] = t;
        }
    }
    for (int len = 2; len <= n; len <<= 1) {
        double ang = -2.0 * 3.14159265358979323846 / (double)len;
        float wr = (float)cos(ang), wi = (float)sin(ang);
        for (int i = 0; i < n; i += len) {
            float cwr = 1.0f, cwi = 0.0f;
            for (int j = 0; j < len / 2; j++) {
                int u = i + j, v = i + j + len / 2;
                float vr = re[v] * cwr - im[v] * cwi;
                float vi = re[v] * cwi + im[v] * cwr;
                re[v] = re[u] - vr; im[v] = im[u] - vi;
                re[u] += vr;       im[u] += vi;
                float nwr = cwr * wr - cwi * wi;
                cwi = cwr * wi + cwi * wr;
                cwr = nwr;
            }
        }
    }
}

/* ---------------- band table ---------------- */

static double rea_band_lo(int b) {
    /* 24 log-spaced bands, 40 Hz .. 11025 Hz */
    double lo = 40.0, hi = 11025.0;
    double t0 = log(lo), t1 = log(hi);
    return exp(t0 + (t1 - t0) * (double)b / (double)REA_BANDS);
}

/* ---------------- engine ---------------- */

ReaTuneAudio *rea_tune_audio_new(void) {
    ReaTuneAudio *a = (ReaTuneAudio *)calloc(1, sizeof(ReaTuneAudio));
    if (!a) return NULL;
    ma_engine_config cfg = ma_engine_config_init();
    cfg.listenerCount = 1;
    if (ma_engine_init(&cfg, &a->engine) != MA_SUCCESS) {
        free(a);
        return NULL;
    }
    a->sample_rate = ma_engine_get_sample_rate(&a->engine);
    if (a->sample_rate == 0) a->sample_rate = 48000;
    a->current = -1;
    a->volume = 1.0f;
    return a;
}

static void rea_track_free(ReaTrack *t) {
    if (!t) return;
    if (t->sound) { ma_sound_uninit(t->sound); free(t->sound); }
    free(t->path);
    free(t->env);
    memset(t, 0, sizeof(*t));
}

void rea_tune_audio_free(ReaTuneAudio *a) {
    if (!a) return;
    for (int i = 0; i < a->count; i++) rea_track_free(&a->tracks[i]);
    free(a->tracks);
    ma_engine_uninit(&a->engine);
    free(a);
}

/* ---------------- spectral analysis ---------------- */

/* Feed mono f32 samples; emits one env row every REA_FFT_N/2 input frames
 * once REA_FFT_N samples are buffered (sliding window, hop = N/2). */
typedef struct {
    float *hist;          /* ring of last REA_FFT_N samples */
    ma_uint32 hist_len;
    ma_uint64 total_in;   /* total mono frames seen */
    float *re, *im;
    float *window;        /* Hann */
    float *env;
    ma_uint32 env_windows, env_cap;
    double peak;
} ReaAnalyzer;

static void rea_analyzer_init(ReaAnalyzer *an) {
    memset(an, 0, sizeof(*an));
    an->hist = (float *)malloc(sizeof(float) * REA_FFT_N);
    an->re = (float *)malloc(sizeof(float) * REA_FFT_N);
    an->im = (float *)malloc(sizeof(float) * REA_FFT_N);
    an->window = (float *)malloc(sizeof(float) * REA_FFT_N);
    for (int i = 0; i < REA_FFT_N; i++)
        an->window[i] = 0.5f - 0.5f * cosf(2.0f * (float)M_PI * (float)i / (float)(REA_FFT_N - 1));
}

static void rea_env_reserve(ReaAnalyzer *an, ma_uint32 need) {
    if (need <= an->env_cap) return;
    ma_uint32 cap = an->env_cap ? an->env_cap : 256;
    while (cap < need) cap *= 2;
    an->env = (float *)realloc(an->env, sizeof(float) * cap * REA_BANDS);
    an->env_cap = cap;
}

/* process one full window ending at current hist position */
static void rea_analyzer_window(ReaAnalyzer *an) {
    for (int i = 0; i < REA_FFT_N; i++) {
        an->re[i] = an->hist[i] * an->window[i];
        an->im[i] = 0.0f;
    }
    rea_fft(an->re, an->im, REA_FFT_N);
    /* magnitude per bin 0..N/2 */
    int half = REA_FFT_N / 2;
    /* bin freq = i * rate / N ; rate = 22050 */
    float *row = NULL;
    rea_env_reserve(an, an->env_windows + 1);
    row = an->env + (size_t)an->env_windows * REA_BANDS;
    for (int b = 0; b < REA_BANDS; b++) {
        double f_lo = rea_band_lo(b);
        double f_hi = rea_band_lo(b + 1);
        int i0 = (int)(f_lo * (double)REA_FFT_N / (double)REA_ANALYSIS_RATE);
        int i1 = (int)(f_hi * (double)REA_FFT_N / (double)REA_ANALYSIS_RATE);
        if (i0 < 1) i0 = 1;
        if (i1 > half) i1 = half;
        if (i1 <= i0) i1 = i0 + 1;
        double acc = 0.0;
        int cnt = 0;
        for (int i = i0; i < i1; i++) {
            double m = sqrt((double)an->re[i] * an->re[i] + (double)an->im[i] * an->im[i]);
            acc += m;
            cnt++;
        }
        double v = cnt ? acc / (double)cnt : 0.0;
        /* perceptual-ish compression */
        v = log1p(v * 8.0) / 3.0;
        if (v > an->peak) an->peak = v;
        row[b] = (float)v;
    }
    an->env_windows++;
}

/* push `n` mono samples; emits windows as enough history accumulates */
static void rea_analyzer_push(ReaAnalyzer *an, const float *mono, ma_uint32 n) {
    ma_uint32 pos = 0;
    while (pos < n) {
        ma_uint32 space = REA_FFT_N - an->hist_len;
        ma_uint32 take = n - pos < space ? n - pos : space;
        memcpy(an->hist + an->hist_len, mono + pos, sizeof(float) * take);
        an->hist_len += take;
        an->total_in += take;
        pos += take;
        if (an->hist_len == REA_FFT_N) {
            rea_analyzer_window(an);
            /* slide by half: keep second half as new history start */
            memmove(an->hist, an->hist + REA_FFT_N / 2, sizeof(float) * (REA_FFT_N / 2));
            an->hist_len = REA_FFT_N / 2;
        }
    }
}

/* ---------------- load / analyze ---------------- */

static int rea_track_add(ReaTuneAudio *a) {
    if (a->count == a->cap) {
        int ncap = a->cap ? a->cap * 2 : 16;
        ReaTrack *nt = (ReaTrack *)realloc(a->tracks, sizeof(ReaTrack) * (size_t)ncap);
        if (!nt) return -1;
        for (int i = a->cap; i < ncap; i++) memset(&nt[i], 0, sizeof(ReaTrack));
        a->tracks = nt;
        a->cap = ncap;
    }
    return a->count++;
}

int rea_tune_load(ReaTuneAudio *a, const char *path_utf8) {
    if (!a || !path_utf8) return -1;

    /* --- playback sound --- */
    ma_sound *snd = (ma_sound *)malloc(sizeof(ma_sound));
    if (!snd) return -1;
    memset(snd, 0, sizeof(*snd));
    ma_result r = ma_sound_init_from_file(&a->engine, path_utf8,
                                        MA_SOUND_FLAG_ASYNC | MA_SOUND_FLAG_NO_SPATIALIZATION,
                                        NULL, NULL, snd);
    if (r != MA_SUCCESS) { free(snd); return -1; }

    /* --- spectral analysis (mono 22050) --- */
    ma_decoder_config dcfg = ma_decoder_config_init(ma_format_f32, 1, REA_ANALYSIS_RATE);
    ma_decoder decoder;
    memset(&decoder, 0, sizeof(decoder));
    ReaAnalyzer an;
    rea_analyzer_init(&an);

    if (ma_decoder_init_file(path_utf8, &dcfg, &decoder) == MA_SUCCESS) {
        ma_uint64 cap_frames = (ma_uint64)(REA_ANALYSIS_RATE * REA_MAX_ANALYZE_SECONDS);
        ma_uint64 done = 0;
        float buf[8192];
        ma_uint64 frames_read = 0;
        while (done < cap_frames) {
            ma_uint32 want = (ma_uint32)((cap_frames - done) < 8192 ? (cap_frames - done) : 8192);
            ma_result rr = ma_decoder_read_pcm_frames(&decoder, buf, want, &frames_read);
            if (rr != MA_SUCCESS || frames_read == 0) break;
            rea_analyzer_push(&an, buf, (ma_uint32)frames_read);
            done += frames_read;
        }
        ma_decoder_uninit(&decoder);
    }

    /* normalize env by global peak into [0,1] */
    float peak = (float)an.peak;
    if (peak < 1e-6f) peak = 1.0f;
    for (ma_uint32 i = 0; i < an.env_windows * REA_BANDS; i++) an.env[i] /= peak;

    int idx = rea_track_add(a);
    if (idx < 0) {
        ma_sound_uninit(snd); free(snd);
        free(an.hist); free(an.re); free(an.im); free(an.window); free(an.env);
        return -1;
    }
    ReaTrack *t = &a->tracks[idx];
    t->sound = snd;
    size_t plen = strlen(path_utf8) + 1;
    t->path = (char *)malloc(plen);
    if (t->path) memcpy(t->path, path_utf8, plen);
    {
        float dur_f = 0.0f;
        if (ma_sound_get_length_in_seconds(snd, &dur_f) == MA_SUCCESS)
            t->duration_s = (double)dur_f;
    }
    /* steal analyzer env */
    t->env = an.env;
    t->env_windows = an.env_windows;
    t->env_cap = an.env_cap;
    an.env = NULL; an.env_windows = 0; an.env_cap = 0;
    free(an.hist); free(an.re); free(an.im); free(an.window);
    return idx;
}

/* ---------------- transport ---------------- */

static void rea_stop_current(ReaTuneAudio *a) {
    if (a->current >= 0 && a->current < a->count) {
        ma_sound_stop(a->tracks[a->current].sound);
    }
    a->current = -1;
}

void rea_tune_play(ReaTuneAudio *a, int track) {
    if (!a || track < 0 || track >= a->count) return;
    rea_stop_current(a);
    ma_sound *s = a->tracks[track].sound;
    ma_sound_seek_to_pcm_frame(s, 0);
    ma_sound_start(s);
    a->current = track;
}

void rea_tune_pause(ReaTuneAudio *a) {
    if (!a || a->current < 0) return;
    ma_sound_stop(a->tracks[a->current].sound);
}

void rea_tune_resume(ReaTuneAudio *a) {
    if (!a || a->current < 0) return;
    ma_sound_start(a->tracks[a->current].sound);
}

void rea_tune_stop(ReaTuneAudio *a) { rea_stop_current(a); }

void rea_tune_seek_ms(ReaTuneAudio *a, double ms) {
    if (!a || a->current < 0) return;
    ma_uint64 frame = (ma_uint64)(ms * 0.001 * (double)a->sample_rate);
    ma_sound_seek_to_pcm_frame(a->tracks[a->current].sound, frame);
}

double rea_tune_pos_ms(ReaTuneAudio *a) {
    if (!a || a->current < 0) return -1.0;
    float cur = 0.0f;
    if (ma_sound_get_cursor_in_seconds(a->tracks[a->current].sound, &cur) != MA_SUCCESS) return -1.0;
    return (double)cur * 1000.0;
}

double rea_tune_dur_ms(ReaTuneAudio *a, int track) {
    if (!a || track < 0 || track >= a->count) return -1.0;
    return a->tracks[track].duration_s * 1000.0;
}

void rea_tune_set_volume(ReaTuneAudio *a, float v) {
    if (!a) return;
    if (v < 0.0f) v = 0.0f;
    if (v > 1.0f) v = 1.0f;
    a->volume = v;
    ma_engine_set_volume(&a->engine, v);
}

float rea_tune_get_volume(ReaTuneAudio *a) { return a ? a->volume : 0.0f; }

int rea_tune_track_count(ReaTuneAudio *a) { return a ? a->count : 0; }

int rea_tune_current(ReaTuneAudio *a) { return a ? a->current : -1; }

const char *rea_tune_track_path(ReaTuneAudio *a, int track) {
    if (!a || track < 0 || track >= a->count) return NULL;
    return a->tracks[track].path;
}

/* envelope access */
ma_uint32 rea_tune_env_windows(ReaTuneAudio *a, int track) {
    if (!a || track < 0 || track >= a->count) return 0;
    return a->tracks[track].env_windows;
}

/* copy one window's 24 band values into out[24]; returns 1 ok, 0 bad args */
int rea_tune_env_read(ReaTuneAudio *a, int track, ma_uint32 win, float *out) {
    if (!a || !out || track < 0 || track >= a->count) return 0;
    ReaTrack *t = &a->tracks[track];
    if (!t->env || win >= t->env_windows) return 0;
    memcpy(out, t->env + (size_t)win * REA_BANDS, sizeof(float) * REA_BANDS);
    return 1;
}

/* bulk copy whole envelope: returns window count, fills dst (caller allocs
 * windows * 24 floats). dst may be NULL to query count only. */
ma_uint32 rea_tune_env_copy(ReaTuneAudio *a, int track, float *dst) {
    if (!a || track < 0 || track >= a->count) return 0;
    ReaTrack *t = &a->tracks[track];
    if (!t->env || t->env_windows == 0) return 0;
    if (dst) memcpy(dst, t->env, sizeof(float) * (size_t)t->env_windows * REA_BANDS);
    return t->env_windows;
}

/* is the current sound actually sounding? */
int rea_tune_is_playing(ReaTuneAudio *a) {
    if (!a || a->current < 0) return 0;
    return ma_sound_is_playing(a->tracks[a->current].sound) ? 1 : 0;
}

