FROM node:22-alpine
WORKDIR /app

COPY package.json ./
COPY apps/api/package.json ./apps/api/
RUN npm install --workspace=apps/api --include-workspace-root=false

COPY apps/api ./apps/api
WORKDIR /app/apps/api
RUN npx prisma generate && npm run build

EXPOSE 3001
CMD ["sh", "-c", "npx prisma db push && node dist/index.js"]
