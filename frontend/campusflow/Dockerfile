FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG VITE_API_BASE_URL=
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ARG VITE_VK_BOT_URL=
ENV VITE_VK_BOT_URL=${VITE_VK_BOT_URL}
ARG VK_GROUP_ID=
ENV VK_GROUP_ID=${VK_GROUP_ID}

RUN npm run build:integration

FROM nginxinc/nginx-unprivileged:alpine

COPY --from=builder /app/dist-integration /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080
