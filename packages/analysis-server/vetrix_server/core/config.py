from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="VETRIX_",
        env_file=".env",
        env_file_encoding="utf-8",
    )

    host: str = "127.0.0.1"
    port: int = 8765
    db_path: Path = Path.home() / ".vetrix" / "vetrix.db"
    log_level: str = "info"
    max_history_entries: int = 100
    # Allow VS Code WebView origins + localhost for dev
    cors_origins: list[str] = [
        "vscode-webview://*",
        "http://localhost:*",
        "http://127.0.0.1:*",
    ]


settings = Settings()
