# Multi-stage build for Vite frontend

# Stage 1: Build the application
FROM node:20-alpine AS builder

# Accept build argument for environment file selection
ARG ENV_FILE=.env

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Copy the appropriate .env file based on build argument
RUN if [ -f "$ENV_FILE" ] && [ "$ENV_FILE" != ".env" ]; then cp "$ENV_FILE" .env; fi

# Build the application
RUN npm run build

# Stage 2: Serve with nginx
FROM nginx:alpine

# Copy built assets from builder stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Copy custom nginx configuration for SPA routing
RUN echo 'server { \
    listen 80; \
    location / { \
        root /usr/share/nginx/html; \
        index index.html; \
        try_files $uri $uri/ /index.html; \
    } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
