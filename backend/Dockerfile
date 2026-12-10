FROM golang:1.23-alpine AS builder

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/migrate ./cmd/migrate \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/create-user ./cmd/create-user

FROM alpine:3.22
RUN apk add --no-cache ca-certificates wget \
    && addgroup -S campus \
    && adduser -S -G campus campus

WORKDIR /app
COPY --from=builder --chown=campus:campus /out/api /app/api
COPY --from=builder --chown=campus:campus /out/migrate /app/migrate
COPY --from=builder --chown=campus:campus /out/create-user /app/create-user
COPY --from=builder --chown=campus:campus /src/migrations /app/migrations

USER campus:campus

EXPOSE 8080

CMD ["/app/api"]
