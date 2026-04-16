#!/usr/bin/env bun

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import YAML from "yaml";

// --- Types ---

interface Instance {
  server: string;
  token: string;
}

interface Config {
  default?: string;
  instances: Record<string, Instance>;
}

// --- Config ---

const CONFIG_DIR = join(homedir(), ".config", "surf");
const CONFIG_FILE = join(CONFIG_DIR, "config.yml");

function ensureConfig() {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true });
  if (!existsSync(CONFIG_FILE))
    writeFileSync(CONFIG_FILE, YAML.stringify({ instances: {} }));
}

function loadConfig(): Config {
  ensureConfig();
  const raw = readFileSync(CONFIG_FILE, "utf-8");
  const parsed = YAML.parse(raw) ?? {};
  return { default: parsed.default, instances: parsed.instances ?? {} };
}

function saveConfig(config: Config) {
  ensureConfig();
  writeFileSync(CONFIG_FILE, YAML.stringify(config));
}

function resolveInstance(name?: string): { name: string; instance: Instance } {
  const config = loadConfig();
  const resolved = name ?? config.default;
  if (!resolved) {
    console.error("No instance specified and no default set.");
    console.error("Usage: surf <cmd> <instance> ... or: surf default <name>");
    process.exit(1);
  }
  const inst = config.instances[resolved];
  if (!inst) {
    const available = Object.keys(config.instances);
    console.error(`Unknown instance: ${resolved}`);
    console.error(
      available.length
        ? `Available: ${available.join(", ")}`
        : "No instances configured. Run: surf add <name> -s <url> -t <token>"
    );
    process.exit(1);
  }
  return { name: resolved, instance: inst };
}

function normalizeServer(server: string): string {
  server = server.replace(/\/_admin\/?#?\/?$/, "").replace(/\/+$/, "");
  if (!server.startsWith("http")) server = `https://${server}`;
  return server;
}

// --- Commands ---

function cmdAdd(args: string[]) {
  const name = args[0];
  if (!name) {
    console.error("Usage: surf add <name> -s <url> -t <token>");
    process.exit(1);
  }

  let server = "",
    token = "";
  for (let i = 1; i < args.length; i++) {
    if ((args[i] === "--server" || args[i] === "-s") && args[i + 1])
      server = args[++i];
    else if ((args[i] === "--token" || args[i] === "-t") && args[i + 1])
      token = args[++i];
  }

  if (!server || !token) {
    console.error("Both --server (-s) and --token (-t) are required");
    process.exit(1);
  }

  server = normalizeServer(server);

  const config = loadConfig();
  config.instances[name] = { server, token };
  saveConfig(config);
  console.log(`Added instance: ${name} → ${server}`);
}

function cmdRemove(args: string[]) {
  const name = args[0];
  if (!name) {
    console.error("Usage: surf remove <name>");
    process.exit(1);
  }
  const config = loadConfig();
  if (!config.instances[name]) {
    console.error(`Instance not found: ${name}`);
    process.exit(1);
  }
  delete config.instances[name];
  saveConfig(config);
  console.log(`Removed instance: ${name}`);
}

function cmdDefault(args: string[]) {
  const config = loadConfig();
  const name = args[0];
  if (!name) {
    console.log(config.default ? `Default: ${config.default}` : "No default set. Run: surf default <name>");
    return;
  }
  if (!config.instances[name]) {
    console.error(`Unknown instance: ${name}`);
    process.exit(1);
  }
  config.default = name;
  saveConfig(config);
  console.log(`Default instance: ${name}`);
}

function cmdInstances() {
  const config = loadConfig();
  const entries = Object.entries(config.instances);
  if (entries.length === 0) {
    console.log(
      "No instances configured. Run: surf add <name> -s <url> -t <token>"
    );
    return;
  }
  for (const [name, inst] of entries) {
    const marker = name === config.default ? " *" : "";
    console.log(`${name}\t${inst.server}${marker}`);
  }
}

function resolveInstanceArgs(args: string[]): { inst: Instance; rest: string[] } {
  const config = loadConfig();
  // If first arg is a known instance name, use it; otherwise use default
  if (args[0] && config.instances[args[0]]) {
    return { inst: resolveInstance(args[0]).instance, rest: args.slice(1) };
  }
  // Try default
  const { instance } = resolveInstance(undefined);
  return { inst: instance, rest: args };
}

function cmdPush(args: string[]) {
  if (args.length === 0) {
    console.error("Usage: surf push [instance] <file|dir...> [/dest]");
    console.error("  Instance defaults to the configured default");
    console.error("  Last arg is remote dest if it starts with /");
    console.error("  Default dest: /");
    process.exit(1);
  }

  const { inst, rest } = resolveInstanceArgs(args);

  let deleteExtraneous = false;
  let includeHidden = false;
  const sources: string[] = [];

  for (const arg of rest) {
    if (arg === "--delete" || arg === "-d") deleteExtraneous = true;
    else if (arg === "--all" || arg === "-a") includeHidden = true;
    else sources.push(arg);
  }

  // Last arg starting with / is the remote destination
  let dest = "/";
  if (sources.length > 1 && sources[sources.length - 1].startsWith("/")) {
    dest = sources.pop()!;
  }

  if (sources.length === 0) {
    console.error("No files or directories specified");
    process.exit(1);
  }

  const resolved = sources.map((s) => resolve(s));
  for (const r of resolved) {
    if (!existsSync(r)) {
      console.error(`Not found: ${r}`);
      process.exit(1);
    }
  }

  const surferArgs = [
    "put",
    "-s", inst.server!,
    "-t", inst.token!,
    ...(deleteExtraneous ? ["--delete"] : []),
    ...(includeHidden ? ["--all"] : []),
    ...resolved,
    dest,
  ];

  const result = Bun.spawnSync(["surfer", ...surferArgs], {
    stdout: "inherit",
    stderr: "inherit",
  });

  process.exit(result.exitCode ?? 0);
}

function cmdLs(args: string[]) {
  const { inst, rest } = resolveInstanceArgs(args);
  const path = rest[0] || "/";

  const result = Bun.spawnSync(
    ["surfer", "get", "-s", inst.server, "-t", inst.token, path],
    { stdout: "inherit", stderr: "inherit" }
  );

  process.exit(result.exitCode ?? 0);
}

function cmdRm(args: string[]) {
  if (args.length === 0) {
    console.error("Usage: surf rm [instance] <path> [-r]");
    process.exit(1);
  }

  const { inst, rest } = resolveInstanceArgs(args);
  const pathArg = rest.find((a) => a !== "-r" && a !== "--recursive");
  if (!pathArg) {
    console.error("No path specified");
    process.exit(1);
  }
  const path = pathArg;
  const recursive = rest.includes("-r") || rest.includes("--recursive");

  const result = Bun.spawnSync(
    [
      "surfer", "del",
      "-s", inst.server,
      "-t", inst.token,
      "--yes",
      ...(recursive ? ["--recursive"] : []),
      path,
    ],
    { stdout: "inherit", stderr: "inherit" }
  );

  process.exit(result.exitCode ?? 0);
}

// --- Main ---

const HELP = `surf — multi-instance Surfer CLI wrapper

Usage: surf <command> [instance] [args]

Instance management:
  add <name> -s <url> -t <token>   Register a Surfer instance
  remove <name>                    Remove an instance
  default [name]                   Get/set the default instance
  instances                        List all configured instances (* = default)

File operations (instance is optional when a default is set):
  push [instance] <file|dir...> [/dest]   Upload files/dirs (default dest: /)
    -d, --delete                          Delete extraneous remote files
    -a, --all                             Include hidden files
  ls [instance] [path]                    List remote files
  rm [instance] <path> [-r]               Delete remote file/dir

Config: ~/.config/surf/config.yml

Examples:
  surf add static -s static.crqpt.com -t xxx
  surf default static
  surf push ./dist/ /                 # uses default instance
  surf push vibe ./build/ / --delete  # explicit instance
  surf ls /
  surf rm /old-page.html`;

const [cmd, ...cmdArgs] = process.argv.slice(2);

switch (cmd) {
  case "add":
    cmdAdd(cmdArgs);
    break;
  case "remove":
    cmdRemove(cmdArgs);
    break;
  case "default":
    cmdDefault(cmdArgs);
    break;
  case "instances":
  case "list":
    cmdInstances();
    break;
  case "push":
  case "put":
    cmdPush(cmdArgs);
    break;
  case "ls":
  case "get":
    cmdLs(cmdArgs);
    break;
  case "rm":
  case "del":
  case "delete":
    cmdRm(cmdArgs);
    break;
  case "--help":
  case "-h":
  case "help":
  case undefined:
    console.log(HELP);
    break;
  default:
    console.error(`Unknown command: ${cmd}`);
    console.log(HELP);
    process.exit(1);
}
