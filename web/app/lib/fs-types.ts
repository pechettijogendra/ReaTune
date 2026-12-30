/** Minimal File System Access API typings (Chromium). */

export interface FileSystemFileHandle {
  kind: 'file'
  name: string
  getFile(): Promise<File>
}

export interface FileSystemDirectoryHandle {
  kind: 'directory'
  name: string
  values(): AsyncIterable<FileSystemHandleLike>
  getDirectoryHandle(name: string): Promise<FileSystemDirectoryHandle>
  getFileHandle(name: string): Promise<FileSystemFileHandle>
  queryPermission?(desc?: { mode?: string }): Promise<PermissionState>
  requestPermission?(desc?: { mode?: string }): Promise<PermissionState>
}

export type FileSystemHandleLike = FileSystemFileHandle | FileSystemDirectoryHandle

declare global {
  interface Window {
    showDirectoryPicker?(opts?: { mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>
  }
}
