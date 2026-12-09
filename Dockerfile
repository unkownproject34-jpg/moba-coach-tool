# One image for both processes: the web app (default command) and the worker (command overridden on its service).
# Node 22 LTS. The build needs the dev dependencies, so NODE_ENV is set to production only after the build.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Generates both Prisma clients (SQLite and Postgres) and builds the Next.js app.
RUN npm run db:generate && npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["sh", "-c", "npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
