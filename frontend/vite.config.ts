import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // Split React and related libraries into their own chunk
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          // Split Hanko authentication into its own chunk
          'hanko-vendor': ['@teamhanko/hanko-elements'],
          // Split all Radix UI components into their own chunk
          'radix-vendor': [
            '@radix-ui/react-avatar',
            '@radix-ui/react-collapsible',
            '@radix-ui/react-dialog',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-label',
            '@radix-ui/react-separator',
            '@radix-ui/react-slot',
            '@radix-ui/react-tabs',
            '@radix-ui/react-tooltip',
          ],
          // Split other utility libraries
          'utils-vendor': ['axios', 'qrcode', 'sonner', 'clsx', 'tailwind-merge'],
          'mapbox-vendor': ['mapbox-gl'],
        },
      },
    },
  },
  server: {
    allowedHosts: ['boss-octopus-normal.ngrok-free.app'],
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
        configure: (proxy, _options) => {
          proxy.on('proxyReq', (proxyReq, req, _res) => {
            if (req.headers.host) {
              proxyReq.setHeader('Host', req.headers.host);
            }
          });
        },
      },
    },
  },
  preview: {
    allowedHosts: ['dialog.ascents.ai', 'boss-octopus-normal.ngrok-free.app'],
  },
})

