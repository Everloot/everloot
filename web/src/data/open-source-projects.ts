import registryFile from "../../../kb/curated/ecosystem.json";
import snapshotFile from "../../../kb/changes/ecosystem.json";
import { parseRegistry, parseSnapshot } from "@kb/ecosystem";

export const ecosystemProjects = parseRegistry(registryFile).projects;
const snapshot = parseSnapshot(snapshotFile);
const scoredIds = new Set(["polestar"]);

export const openSourceProjects = ecosystemProjects.filter((project) =>
  project.id === "everloot" || project.id === "polestar" ||
  Boolean(snapshot.projects[project.id]?.status === "ok" && snapshot.projects[project.id]?.license),
);
export const scoredProjects = openSourceProjects.filter((project) => scoredIds.has(project.id));

export function projectHref(id: string): string {
  if (id === "everloot") return "/addon";
  if (id === "polestar") return "/addons/polestar";
  return `/addons/ecosystem/${encodeURIComponent(id)}`;
}
