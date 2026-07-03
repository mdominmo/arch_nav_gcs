/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GCS_BACKEND_HTTP_URL?: string;
  readonly VITE_GCS_BACKEND_WS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
