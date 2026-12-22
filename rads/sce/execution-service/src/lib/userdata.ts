import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.env.LAMBDA_TASK_ROOT ?? process.cwd();

const template = readFileSync(join(ROOT, "userdata.sh.tmpl"), "utf8");

export interface UserDataValues {
  algorithmId: string;
  costHost: string;
  launchEpoch: number;
  logHost: string;
  telemetryHost: string;
  pdmUrl: string;
  region: string;
  runId: string;
  s3Bucket: string;
  s3Key: string;
  size?: number;
  webhookUrl: string;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function userData(values: UserDataValues): string {
  const replacements: Record<string, string> = {
    AlgorithmId: values.algorithmId,
    CostHost: values.costHost,
    CPUCount: "1",
    LaunchEpoch: values.launchEpoch.toString(),
    LogHost: values.logHost,
    TelemetryHost: values.telemetryHost,
    MemoryMiB: "2048",
    PdmUrl: values.pdmUrl,
    Region: values.region,
    RunId: values.runId,
    S3Bucket: values.s3Bucket,
    S3Key: values.s3Key,
    Size: values.size?.toString() ?? "",
    WebhookUrl: shellQuote(values.webhookUrl),
  };

  return Object.entries(replacements).reduce(
    (rendered, [name, value]) => rendered.replaceAll(`{{.${name}}}`, value),
    template,
  );
}
