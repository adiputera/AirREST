# Build stage
FROM golang:1.26-alpine AS builder

WORKDIR /app

# Install ca-certificates for Go module proxy TLS
RUN apk add --no-cache ca-certificates

# Copy go mod and sum
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build statically linked binary
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-w -s" -o /app/airrest-server ./cmd/server

# Final runtime stage
FROM alpine:3.21

WORKDIR /app

RUN apk add --no-cache ca-certificates tzdata && \
    addgroup -S airrest && \
    adduser -S -G airrest airrest

COPY --from=builder --chown=airrest:airrest /app/airrest-server /app/airrest-server

USER airrest

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-8080}/health" || exit 1

ENTRYPOINT ["/app/airrest-server"]
