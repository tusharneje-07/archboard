import type { NodeData } from "../diagram/types";

export type IconCategory =
  | "Programming Languages"
  | "Frameworks"
  | "Databases"
  | "Cloud Providers"
  | "Hosting"
  | "DevOps"
  | "Developer Tools"
  | "Networking"
  | "General Icons";
export type StoreIcon = {
  id: string;
  name: string;
  category: IconCategory;
  aliases: string[];
  source: NonNullable<NodeData["imageAssetSource"]>;
  url: string;
};
export const iconCategories: IconCategory[] = [
  "All" as IconCategory,
  "Programming Languages",
  "Frameworks",
  "Databases",
  "Cloud Providers",
  "Hosting",
  "DevOps",
  "Developer Tools",
  "Networking",
  "General Icons",
];
export const simpleIcon = (
  id: string,
  name: string,
  category: IconCategory,
  aliases: string[] = [],
  color?: string,
): StoreIcon => ({
  id: `simple-icons:${id}`,
  name,
  category,
  aliases,
  source: "simple-icons",
  url: `https://cdn.simpleicons.org/${id}${color ? `/${color}` : ""}`,
});
export const iconManifest: StoreIcon[] = [
  simpleIcon("python", "Python", "Programming Languages", ["py"]),
  simpleIcon("javascript", "JavaScript", "Programming Languages", ["js", "ecmascript"]),
  simpleIcon("typescript", "TypeScript", "Programming Languages", ["ts"]),
  simpleIcon("go", "Go", "Programming Languages", ["golang"]),
  simpleIcon("rust", "Rust", "Programming Languages"),
  simpleIcon("react", "React", "Frameworks", ["reactjs"]),
  simpleIcon("vite", "Vite", "Developer Tools", ["bundler"]),
  simpleIcon("nextdotjs", "Next.js", "Frameworks", ["next", "nextjs"]),
  simpleIcon("django", "Django", "Frameworks", ["python web"]),
  {
    id: "iconify:tabler:pillow",
    name: "Pillow",
    category: "Developer Tools",
    aliases: ["python imaging", "pil"],
    source: "iconify",
    url: "https://api.iconify.design/tabler/pillow.svg?height=64",
  },
  simpleIcon("postgresql", "PostgreSQL", "Databases", ["postgres", "sql"]),
  simpleIcon("mysql", "MySQL", "Databases", ["sql"]),
  simpleIcon("mongodb", "MongoDB", "Databases", ["mongo", "nosql"]),
  simpleIcon("redis", "Redis", "Databases", ["cache"]),
  simpleIcon("sqlite", "SQLite", "Databases", ["sql"]),
  {
    id: "iconify:logos:aws",
    name: "AWS",
    category: "Cloud Providers",
    aliases: ["amazon", "amazon web services", "cloud"],
    source: "iconify",
    url: "https://api.iconify.design/logos/aws.svg?height=64",
  },
  simpleIcon("googlecloud", "Google Cloud", "Cloud Providers", ["gcp", "cloud"]),
  simpleIcon("microsoftazure", "Microsoft Azure", "Cloud Providers", ["azure", "cloud"]),
  simpleIcon("render", "Render", "Hosting", ["hosting", "cloud"]),
  simpleIcon("vercel", "Vercel", "Hosting", ["deployment"]),
  simpleIcon("netlify", "Netlify", "Hosting", ["deployment"]),
  simpleIcon("docker", "Docker", "DevOps", ["container"]),
  simpleIcon("kubernetes", "Kubernetes", "DevOps", ["k8s", "container orchestration"]),
  simpleIcon("githubactions", "GitHub Actions", "DevOps", ["ci", "cd", "automation"]),
  simpleIcon("gitlab", "GitLab", "DevOps", ["git", "ci"]),
  simpleIcon("npm", "npm", "Developer Tools", ["node package manager"]),
  simpleIcon("git", "Git", "Developer Tools", ["version control"]),
  simpleIcon("graphql", "GraphQL", "Networking", ["api"]),
  simpleIcon("nginx", "NGINX", "Networking", ["proxy", "web server"]),
  simpleIcon("apache", "Apache", "Networking", ["web server"]),
  {
    id: "iconify:mdi-database",
    name: "Database",
    category: "General Icons",
    aliases: ["storage", "data"],
    source: "iconify",
    url: "https://api.iconify.design/mdi/database.svg?height=64",
  },
  {
    id: "iconify:mdi-cloud",
    name: "Cloud",
    category: "General Icons",
    aliases: ["hosting", "server"],
    source: "iconify",
    url: "https://api.iconify.design/mdi/cloud.svg?height=64",
  },
  {
    id: "svg-logos:server",
    name: "Server",
    category: "General Icons",
    aliases: ["backend", "infrastructure"],
    source: "svg-logos",
    url: "https://cdn.jsdelivr.net/gh/gilbarbara/logos/logos/server.svg",
  },
];
export function inferIconCategory(identifier: string): IconCategory {
  const value = identifier.toLowerCase();
  if (/(python|javascript|typescript|golang|rust|ruby|php|java|kotlin|swift|csharp|cpp)/.test(value))
    return "Programming Languages";
  if (/(react|vue|angular|svelte|next|nuxt|django|rails|laravel|spring|flutter|tailwind)/.test(value))
    return "Frameworks";
  if (/(postgres|mysql|mongo|redis|sqlite|database|databricks|supabase|firebase)/.test(value)) return "Databases";
  if (/(aws|amazon|azure|google-cloud|googlecloud|gcp|oracle-cloud|digitalocean)/.test(value)) return "Cloud Providers";
  if (/(vercel|netlify|render|heroku|fly|cloudflare-pages)/.test(value)) return "Hosting";
  if (/(docker|kubernetes|jenkins|terraform|ansible|gitlab|github-actions|circleci)/.test(value)) return "DevOps";
  if (/(npm|yarn|vite|webpack|git|github|gitlab|storybook|eslint|prettier|pillow)/.test(value))
    return "Developer Tools";
  if (/(nginx|apache|graphql|grpc|mqtt|tcp|router|network)/.test(value)) return "Networking";
  return "General Icons";
}
