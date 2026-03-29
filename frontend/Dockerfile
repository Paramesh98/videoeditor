FROM node:20-bookworm-slim

WORKDIR /app

# Install dependencies
COPY package.json ./
RUN npm install

# Copy source
COPY next.config.js postcss.config.js tsconfig.json next-env.d.ts ./
COPY src ./src/

EXPOSE 3000

CMD ["npm", "run", "dev"]
