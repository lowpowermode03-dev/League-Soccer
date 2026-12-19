import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import validator from "gltf-validator";

const modelUrl = new URL("../public/models/compact-player.gltf", import.meta.url);
const source = await readFile(modelUrl, "utf8");
const report = await validator.validateString(source, {
  uri: fileURLToPath(modelUrl),
  writeTimestamp: false,
  maxIssues: 1000,
});
const summary = {
  validatorVersion: report.validatorVersion,
  validatedAt: report.validatedAt,
  issues: report.issues,
  info: report.info,
};
console.log(JSON.stringify({
  validatorVersion: report.validatorVersion,
  numErrors: report.issues.numErrors,
  numWarnings: report.issues.numWarnings,
  numInfos: report.issues.numInfos,
  numHints: report.issues.numHints,
  messages: report.issues.messages,
  animationCount: report.info?.animationCount,
  skinCount: report.info?.skinCount,
  totalVertexCount: report.info?.totalVertexCount,
}, null, 2));
if (process.env.GLTF_REPORT) {
  await writeFile(process.env.GLTF_REPORT, `${JSON.stringify(summary, null, 2)}\n`);
}
if (report.issues.numErrors > 0) process.exitCode = 1;
