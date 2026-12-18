# ZAYA AI - production image (works on Render, Hugging Face Spaces, Fly, Railway)
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY . .

# Vercel/other hosts inject PORT; default keeps local runs simple
ENV PORT=4173
EXPOSE 4173

CMD ["node", "server/index.js"]
