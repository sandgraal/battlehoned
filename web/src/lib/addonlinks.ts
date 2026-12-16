/**
 * Where an installed addon can be read about or fetched (M28-08): its GitHub
 * repository first, then CurseForge and Wago by the ids its TOC file gives,
 * then the website it names. A TOC value is the addon author's text, so an
 * address is used only when it parses as https: with no user name or password.
 * With no address at all, two searches by the folder's name stand in.
 */

export interface SourceLink {
  site: "github" | "curseforge" | "wago" | "website" | "search";
  label: string;
  url: string;
}

const ORDER: readonly SourceLink["site"][] = ["github", "curseforge", "wago", "website", "search"];

function httpsUrl(value: string): URL | null {
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function fromAddress(value: string): SourceLink | null {
  const u = httpsUrl(value);
  if (!u) return null;
  if (under(u.hostname, "github.com")) return { site: "github", label: "GitHub", url: u.href };
  if (under(u.hostname, "curseforge.com")) return { site: "curseforge", label: "CurseForge", url: u.href };
  if (under(u.hostname, "wago.io")) return { site: "wago", label: "Wago", url: u.href };
  return { site: "website", label: `Website (${u.hostname})`, url: u.href };
}

export function sourceLinks(
  name: string,
  fields: readonly (readonly [string, string])[],
  repoUrl: string | null,
): SourceLink[] {
  const found = new Map<SourceLink["site"], SourceLink>();
  const add = (link: SourceLink | null) => {
    if (link && !found.has(link.site)) found.set(link.site, link);
  };
  if (repoUrl) add(fromAddress(repoUrl));
  for (const [key, value] of fields) {
    const k = key.toLowerCase();
    const v = value.trim();
    if (k === "x-curse-project-id" && /^[0-9]{1,10}$/.test(v)) {
      add({ site: "curseforge", label: "CurseForge", url: `https://www.curseforge.com/projects/${v}` });
    } else if (k === "x-wago-id" && /^[A-Za-z0-9]{4,16}$/.test(v)) {
      add({ site: "wago", label: "Wago", url: `https://addons.wago.io/addons/${v}` });
    } else if (k === "x-github" && /^[A-Za-z0-9_-][A-Za-z0-9_.-]*\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(v)) {
      add({ site: "github", label: "GitHub", url: `https://github.com/${v}` });
    } else if (k === "x-github" || k === "x-website") {
      add(fromAddress(v));
    }
  }
  if (found.size === 0) {
    const q = encodeURIComponent(name);
    return [
      { site: "search", label: "Search CurseForge", url: `https://www.curseforge.com/wow/search?search=${q}` },
      { site: "search", label: "Search GitHub", url: `https://github.com/search?type=repositories&q=${q}` },
    ];
  }
  return ORDER.flatMap((s) => found.get(s) ?? []);
}
