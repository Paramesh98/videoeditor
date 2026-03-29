const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api";
const BACKEND = API.replace(/\/api$/, "");

export function getMediaUrl(localPath: string): string {
  if (!localPath) return "";
  if (localPath.startsWith("http")) return localPath;
  const idx = localPath.indexOf("uploads/");
  if (idx >= 0) return `${BACKEND}/${localPath.substring(idx)}`;
  return localPath;
}

export const api = {
  createProject: (name: string) =>
    fetch(`${API}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).then((r) => r.json()),
  getProjects: () => fetch(`${API}/projects`).then((r) => r.json()),
  getProject: (id: string) => fetch(`${API}/projects/${id}`).then((r) => r.json()),
  uploadAudio: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("audio", file);
    return fetch(`${API}/projects/${id}/upload`, { method: "POST", body: fd }).then((r) => r.json());
  },
  generate: (id: string) => fetch(`${API}/projects/${id}/generate`, { method: "POST" }).then((r) => r.json()),
  render: (id: string, res?: string) =>
    fetch(`${API}/projects/${id}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resolution: res || "1920x1080" }),
    }).then((r) => r.json()),
  saveTimeline: (id: string, timeline: any) =>
    fetch(`${API}/projects/${id}/timeline`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(timeline),
    }).then((r) => r.json()),
  getVersions: (id: string) => fetch(`${API}/projects/${id}/versions`).then((r) => r.json()),
  agentChat: (id: string, message: string) =>
    fetch(`${API}/projects/${id}/agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    }).then((r) => r.json()),
  getAgentLogs: (id: string) => fetch(`${API}/projects/${id}/agent-logs`).then((r) => r.json()),
  sse: (id: string) => new EventSource(`${API}/projects/${id}/progress`),
  getDownloadUrl: (id: string) => `${API}/projects/${id}/download`,
  getPreviewUrl: (id: string) => `${API}/projects/${id}/preview`,
};
