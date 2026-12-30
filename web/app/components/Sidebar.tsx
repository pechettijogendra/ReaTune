import { Logo } from './Logo'

interface Props {
  trackCount: number
  status: string
  widgetOpen: boolean
  onToggleWidget: () => void
  onPickFolder: () => void
  onRescan: () => void
  hasRoot: boolean
  onAddSpotify?: () => void
}

export function Sidebar(p: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo size={36} />
        <span className="brand-name">ReaTune</span>
      </div>

      <nav className="nav">
        <div className="nav-item active">
          <span className="nav-glyph">◈</span> Library
        </div>
      </nav>

      <button
        className={`btn btn-widget${p.widgetOpen ? ' btn-primary' : ''}`}
        onClick={p.onToggleWidget}
      >
        {p.widgetOpen ? 'Hide liquid widget' : 'Show liquid widget'}
      </button>

      <div className="side-spacer" />

      <div className="add-folder">
        <div className="add-label">Music folder</div>
        <button className="btn btn-ghost" onClick={p.onPickFolder}>
          {p.hasRoot ? 'Change folder' : 'Choose folder…'}
        </button>
        {p.hasRoot && (
          <button className="btn btn-ghost btn-sm" onClick={p.onRescan}>Rescan</button>
        )}
      </div>

      {p.onAddSpotify && (
        <div className="add-folder">
          <div className="add-label">Add Music</div>
          <button className="btn btn-ghost" onClick={p.onAddSpotify}>
            Spotify / Audio URL
          </button>
        </div>
      )}

      <div className="side-status">{p.status}</div>
      <div className="side-count">{p.trackCount} tracks</div>
    </aside>
  )
}
