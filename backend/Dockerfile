# Çok aşamalı: statik Go binary'si + minimal çalışma imajı.
FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata
COPY --from=build /out/server /usr/local/bin/server
# Konfig tamamen env'den (internal/config); .env dosyası imaja GİRMEZ.
EXPOSE 8080 8081
ENTRYPOINT ["server"]
