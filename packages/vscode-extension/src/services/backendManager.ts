import * as vscode from "vscode";
import { ChildProcess, spawn } from "child_process";
import { getConfig } from "./configService";

const HEALTH_URL = () => `${getConfig().backend.host}/api/v1/health`;
const HEALTH_INTERVAL_MS = 30_000;
const STARTUP_RETRIES = 10;
const STARTUP_RETRY_DELAY_MS = 1000;

export class BackendManager implements vscode.Disposable {
  private process: ChildProcess | null = null;
  private healthTimer: NodeJS.Timer | null = null;
  private outputChannel: vscode.OutputChannel;
  private _isReady = false;

  constructor(outputChannel: vscode.OutputChannel) {
    this.outputChannel = outputChannel;
  }

  get isReady(): boolean {
    return this._isReady;
  }

  async start(): Promise<boolean> {
    const config = getConfig();
    if (!config.backend.autoStart) {
      this._isReady = await this.checkHealth();
      return this._isReady;
    }

    // If already running externally, just confirm health
    if (await this.checkHealth()) {
      this._isReady = true;
      this.startHealthPolling();
      return true;
    }

    this.log("Starting Vetrix analysis server …");
    this.process = spawn(config.backend.pythonPath, ["-m", "vetrix_server.main"], {
      stdio: ["ignore", "pipe", "pipe"],
      detached: false,
    });

    this.process.stdout?.on("data", (d) => this.log(d.toString()));
    this.process.stderr?.on("data", (d) => this.log(d.toString()));
    this.process.on("exit", (code) => {
      this.log(`Analysis server exited with code ${code}`);
      this._isReady = false;
    });

    // Wait for the server to become healthy
    for (let i = 0; i < STARTUP_RETRIES; i++) {
      await delay(STARTUP_RETRY_DELAY_MS);
      if (await this.checkHealth()) {
        this._isReady = true;
        this.log("Analysis server is ready ✓");
        this.startHealthPolling();
        return true;
      }
    }

    this.log("ERROR: Analysis server did not become healthy in time.");
    vscode.window.showErrorMessage(
      "Vetrix: Could not start the analysis server. " +
        "Make sure vetrix-server is installed: pip install vetrix-server"
    );
    return false;
  }

  private async checkHealth(): Promise<boolean> {
    try {
      const resp = await fetch(HEALTH_URL(), { signal: AbortSignal.timeout(2000) });
      return resp.ok;
    } catch {
      return false;
    }
  }

  private startHealthPolling(): void {
    this.healthTimer = setInterval(async () => {
      const ok = await this.checkHealth();
      if (!ok && this._isReady) {
        this._isReady = false;
        this.log("Health check failed — server may have crashed.");
        // Attempt restart
        await this.start();
      }
    }, HEALTH_INTERVAL_MS);
  }

  private log(msg: string): void {
    this.outputChannel.appendLine(`[Vetrix Backend] ${msg.trimEnd()}`);
  }

  dispose(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer as unknown as number);
    }
    if (this.process) {
      this.process.kill("SIGTERM");
      this.process = null;
    }
    this._isReady = false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
