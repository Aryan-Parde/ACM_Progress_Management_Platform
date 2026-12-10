from __future__ import annotations

import uvicorn

from app.config import load_config
from app.main import create_app

config = load_config()
app = create_app(config=config)

if __name__ == "__main__":
    print(
        f"ACM CodeHub FastAPI listening on http://localhost:{config.port} "
        f"(storage={config.storage_driver}, dataDir={config.data_dir})"
    )
    uvicorn.run("main:app", host="0.0.0.0", port=config.port, reload=False)
