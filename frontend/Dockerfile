# Next.js standalone çıktısıyla minimal prod imajı.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_* build anında gömülür — deploy.yml build-arg olarak geçer.
ARG NEXT_PUBLIC_GA_ID
ARG NEXT_PUBLIC_SITE_URL
# Varlık CDN'i (cdn.report.gg). Boşsa görseller ana alan adının /dd yolundan
# gider — build zamanı sabit olmalı ki sunucu ve istemci aynı src'yi üretsin.
ARG NEXT_PUBLIC_CDN_URL
ENV NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_CDN_URL=$NEXT_PUBLIC_CDN_URL
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
# GRAPHQL_INTERNAL_URL / NEXT_PUBLIC_SITE_URL compose'dan gelir.
CMD ["node", "server.js"]
