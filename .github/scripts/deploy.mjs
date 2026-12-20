// Ship only tracked application files. Vercel builds them with its own production settings.
import { execFileSync } from "node:child_process";
import { readFileSync, lstatSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const { VERCEL_TOKEN: token, VERCEL_ORG_ID: team, VERCEL_PROJECT_ID: project, GITHUB_SHA: sha } = process.env;
if (!token || !team || !project || !sha) throw new Error("Missing deployment settings");
if (execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== sha)
  throw new Error("Checkout does not match the tested revision");

const paths = [
  "advisor", "agents", "api", "assets", "cloud", "data", "modules", "server", "shared", "system",
  "advisor.html", "app.js", "engine.js", "index.html", "styles.css", "package.json", "package-lock.json", "vercel.json",
];
const tracked = execFileSync("git", ["ls-files", "-z", "--", ...paths], { encoding: "utf8" });
const files = tracked.split("\0").filter(Boolean).map(file => {
  if (/(^|\/)(\.env|\.vercel\/|class-link)/.test(file) || !lstatSync(file).isFile())
    throw new Error("Unexpected file in deployment");
  return { file, encoding: "base64", data: readFileSync(file, "base64") };
});

async function vercel(path, payload) {
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", team);
  const response = await fetch(url, {
    method: payload ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw new Error(`Vercel HTTP ${response.status}: ${error?.code || "request failed"}`);
  }
  return response.json();
}

const projectPath = "/v9/projects/" + encodeURIComponent(project);
const destination = await vercel(projectPath);
if (destination.id !== project || destination.name !== "shiba-study-uk")
  throw new Error("Wrong production project");

console.log(`Deploying ${files.length} files from ${sha}`);
const { id } = await vercel("/v13/deployments", {
  name: destination.name, project, files, target: "production", meta: { groupSha: sha },
});
if (!id) throw new Error("Missing deployment ID");

for (let i = 0; i < 90; i++) {
  await wait(5000);
  const { readyState, aliasError } = await vercel("/v13/deployments/" + encodeURIComponent(id));
  if (aliasError) throw new Error("Production domain assignment failed");
  if (["ERROR", "CANCELED"].includes(readyState)) throw new Error(`Deployment ${readyState}`);
  if (readyState !== "READY" || (await vercel(projectPath)).targets?.production?.id !== id) continue;

  const host = "shiba-study-uk.vercel.app";
  if ((await vercel("/v13/deployments/" + host)).id !== id) continue;
  const check = path => fetch("https://" + host + path, {
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  const [home, health] = await Promise.all([check("/"), check("/api/health")]);
  if (!home.ok || !(await home.text()).includes("<html data-cloud") ||
      !health.ok || (await health.json()).ok !== true) throw new Error("Site health check failed");
  console.log(`Production verified for ${sha}`);
  process.exit(0);
}
throw new Error("Timed out waiting for the production domain");
