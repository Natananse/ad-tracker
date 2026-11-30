import { readdir, readFile, writeFile } from "node:fs/promises";

const directory = new URL(
	"../packages/api/modules/connections/providers/",
	import.meta.url,
);
const output = new URL("../registered-providers.ts", directory);
const names = (await readdir(directory))
	.filter((name) => /^[a-z][a-zA-Z0-9]*\.ts$/.test(name))
	.map((name) => name.slice(0, -3))
	.sort();
const content = [
	"// Generated from providers/*.ts by scripts/generate-connection-registry.mjs.",
	...names.map((name) => `import { ${name} } from "./providers/${name}";`),
	"",
	`export const registeredProviders = [${names.join(", ")}];`,
	"",
].join("\n");
if ((await readFile(output, "utf8").catch(() => "")) !== content) {
	await writeFile(output, content);
}
