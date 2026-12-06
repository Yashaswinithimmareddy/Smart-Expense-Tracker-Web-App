FROM node:22-alpine
WORKDIR /app

ARG VITE_API=http://localhost:3001
ENV VITE_API=${VITE_API}

COPY package.json ./
COPY packages/ui/package.json ./packages/ui/
COPY apps/web/package.json ./apps/web/
RUN npm install --workspace=apps/web --workspace=packages/ui

COPY packages/ui ./packages/ui
COPY apps/web ./apps/web
WORKDIR /app/apps/web
RUN npm run build

EXPOSE 5173
CMD ["npm", "run", "preview"]
