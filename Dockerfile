FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@11.25.0 && pnpm install --prod --frozen-lockfile
COPY server.mjs multiplayer.mjs index.html materials.html models.html ./
COPY src ./src
COPY ui ./ui
ENV HOST=0.0.0.0 PORT=4173
EXPOSE 4173
USER node
CMD ["node", "server.mjs"]