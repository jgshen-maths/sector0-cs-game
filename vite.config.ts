/// <reference types="vitest/config" />
import { renameSync } from 'node:fs';
import { join } from 'node:path';

import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** WO-28：离线单文件版的文件名。产物放在 `dist/offline/` 下，随 GitHub Pages 一起发布，也可以整份拷走双击打开。 */
export const OFFLINE_FILE = 'sector0-offline.html';

/** 把单文件版的 `index.html` 改名为 `OFFLINE_FILE`，免得下载下来只叫 index.html。 */
function renameOffline(): Plugin {
  return {
    name: 'sector0-offline-name',
    apply: 'build',
    enforce: 'post',
    writeBundle(options) {
      const dir = options.dir ?? 'dist/offline';
      renameSync(join(dir, 'index.html'), join(dir, OFFLINE_FILE));
    },
  };
}

export default defineConfig(({ mode }) => {
  const offline = mode === 'offline';
  return {
    base: './',
    plugins: offline ? [viteSingleFile({ removeViteModuleLoader: true }), renameOffline()] : [],
    build: offline
      ? {
          target: 'es2022',
          outDir: 'dist/offline',
          emptyOutDir: true,
          // 单文件：脚本与样式全部内联，不拆块、不留任何外部资源。
          assetsInlineLimit: Number.MAX_SAFE_INTEGER,
          cssCodeSplit: false,
        }
      : {
          target: 'es2022',
          outDir: 'dist',
        },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});
