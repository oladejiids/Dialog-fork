# Ascents Dialog - Frontend

React + TypeScript + Vite frontend for Ascents Dialog video collaboration platform.

## 🚀 Quick Start

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

## 🏗️ Tech Stack

- **React 19.1** - UI framework
- **TypeScript 5.8** - Type safety
- **Vite** - Build tool and dev server
- **React Router** - Client-side routing
- **TailwindCSS** - Utility-first CSS
- **shadcn/ui** - Component library
- **Radix UI** - Accessible primitives
- **dnd-kit** - Drag-and-drop functionality
- **HLS.js** - Adaptive video streaming

## 📁 Project Structure

```
src/
├── components/
│   ├── pages/          # Page components (routes)
│   ├── partials/       # Reusable sections
│   └── ui/             # shadcn/ui components
├── context/            # React context providers
├── hooks/              # Custom React hooks
├── lib/                # Utilities and API client
├── types/              # TypeScript type definitions
└── constants/          # App constants
```

## 🔧 Key Features

- **Video Player**: Custom HLS player with quality selector
- **Screen Recording**: Browser-based screen capture
- **Task Management**: Drag-and-drop task organization
- **Real-Time Analytics**: Watch activity tracking
- **Share Links**: QR code generation and link management
- **Dark Mode**: Full theme support
- **Responsive Design**: Mobile-first approach

## 🐳 Docker Build

Multi-stage Dockerfile for optimized production builds:

```bash
# Build image
docker build -t dialog-frontend .

# Run container
docker run -p 80:80 dialog-frontend
```

The Docker image uses nginx to serve the static build with proper caching headers.

## 🔗 Backend Integration

Configure backend API URL in development:

```typescript
// vite.config.ts
server: {
  proxy: {
    '/api': 'http://localhost:8080'
  }
}
```

In production, nginx handles routing to the backend.

## 📦 Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build locally
- `npm run lint` - Lint code with ESLint

## 🎨 Styling

Tailwind CSS with custom configuration:
- Custom color scheme
- Dark mode support
- Component-specific styles in `index.css`
- shadcn/ui theming via CSS variables

## 🧩 Adding Components

Use shadcn/ui CLI to add new components:

```bash
npx shadcn@latest add [component-name]
```

Components are added to `src/components/ui/`.

## 🔐 Authentication

Integrated with Hanko for passkey-based authentication:
- `AuthContext` provides auth state
- `<HankoAuth>` component for login/register
- Protected routes with `useRequireAuth` hook

## 📝 License

MIT License - see root LICENSE file for details.
