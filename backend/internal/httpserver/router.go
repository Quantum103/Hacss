package httpserver

import (
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/adminextras"
	"github.com/Quantum103/Hacss/backend/internal/administration"
	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/curator"
	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/Quantum103/Hacss/backend/internal/moderation"
	"github.com/Quantum103/Hacss/backend/internal/registrations"
	"github.com/Quantum103/Hacss/backend/internal/studentactivity"
	"github.com/Quantum103/Hacss/backend/internal/studentdetails"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

const APIPrefix = "/api/v1"

type RouterOptions struct {
	DemoLogin              bool
	AllowedOrigins         []string
	TrustedProxies         []*net.IPNet
	AuthHandler            *auth.Handler
	EventsHandler          *events.Handler
	ModerationHandler      *moderation.Handler
	RegistrationsHandler   *registrations.Handler
	AdministrationHandler  *administration.Handler
	CuratorHandler         *curator.Handler
	AdminExtrasHandler     *adminextras.Handler
	StudentDetailsHandler  *studentdetails.Handler
	StudentActivityHandler *studentactivity.Handler
}

func NewRouter(logger *slog.Logger, db pinger, readinessTimeout time.Duration, options ...RouterOptions) http.Handler {
	var cfg RouterOptions
	if len(options) > 0 {
		cfg = options[0]
	}
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(requestLogger(logger))
	r.Use(recoverer(logger))
	r.Use(corsMiddleware(cfg.AllowedOrigins, cfg.TrustedProxies))
	r.Get("/health/live", liveHandler)
	r.Get("/health/ready", readyHandler(db, readinessTimeout))

	api := chi.NewRouter()
	api.NotFound(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, http.StatusNotFound, "not_found", "The requested resource was not found.", nil)
	})
	api.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "The HTTP method is not allowed for this resource.", nil)
	})
	api.Get("/demo/availability", func(w http.ResponseWriter, _ *http.Request) {
		events.WriteJSON(w, http.StatusOK, map[string]any{"data": cfg.DemoLogin})
	})
	if cfg.AuthHandler != nil {
		api.Route("/auth", cfg.AuthHandler.MountRoutes)
	}
	if cfg.EventsHandler != nil {
		cfg.EventsHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.ModerationHandler != nil {
		cfg.ModerationHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.RegistrationsHandler != nil {
		cfg.RegistrationsHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.AdministrationHandler != nil {
		cfg.AdministrationHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.CuratorHandler != nil {
		cfg.CuratorHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.AdminExtrasHandler != nil {
		cfg.AdminExtrasHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.StudentDetailsHandler != nil {
		cfg.StudentDetailsHandler.MountRoutes(api, cfg.AuthHandler)
	}
	if cfg.StudentActivityHandler != nil {
		cfg.StudentActivityHandler.MountRoutes(api, cfg.AuthHandler)
	}
	r.Mount(APIPrefix, api)
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, http.StatusNotFound, "not_found", "The requested resource was not found.", nil)
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "The HTTP method is not allowed for this resource.", nil)
	})
	return r
}

func corsMiddleware(origins []string, trustedProxies []*net.IPNet) func(http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(origins))
	for _, origin := range origins {
		if origin != "*" {
			allowed[origin] = struct{}{}
		}
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if len(allowed) == 0 {
				next.ServeHTTP(w, r)
				return
			}
			origin := r.Header.Get("Origin")
			if origin != "" {
				if _, ok := allowed[origin]; !ok && !isSameOriginRequest(r, origin, trustedProxies) {
					writeError(w, r, http.StatusForbidden, "csrf_failed", "The request origin is not allowed.", nil)
					return
				}
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token")
				w.Header().Set("Access-Control-Max-Age", "600")
				w.Header().Add("Vary", "Origin")
			}
			if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
				if origin == "" {
					writeError(w, r, http.StatusForbidden, "csrf_failed", "The request origin is not allowed.", nil)
					return
				}
				method := strings.ToUpper(strings.TrimSpace(r.Header.Get("Access-Control-Request-Method")))
				switch method {
				case "GET", "POST", "PUT", "PATCH", "DELETE":
				default:
					writeError(w, r, http.StatusForbidden, "csrf_failed", "The requested CORS method is not allowed.", nil)
					return
				}
				for _, header := range strings.Split(r.Header.Get("Access-Control-Request-Headers"), ",") {
					switch strings.ToLower(strings.TrimSpace(header)) {
					case "", "content-type", "x-csrf-token":
					default:
						writeError(w, r, http.StatusForbidden, "csrf_failed", "The requested CORS header is not allowed.", nil)
						return
					}
				}
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}


func isSameOriginRequest(r *http.Request, origin string, trustedProxies []*net.IPNet) bool {
	originURL, err := url.Parse(origin)
	if err != nil || originURL.Host == "" ||
		(originURL.Scheme != "http" && originURL.Scheme != "https") ||
		originURL.User != nil || originURL.Path != "" || originURL.RawQuery != "" ||
		originURL.ForceQuery || originURL.Fragment != "" {
		return false
	}

	requestHost, err := url.Parse("//" + r.Host)
	if err != nil || requestHost.Host == "" || requestHost.User != nil || requestHost.Path != "" {
		return false
	}

	requestScheme := "http"
	if r.TLS != nil {
		requestScheme = "https"
	}
	if isTrustedProxy(r.RemoteAddr, trustedProxies) {
		forwardedProto := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0]))
		switch forwardedProto {
		case "http", "https":
			requestScheme = forwardedProto
		case "":
			// Use the connection scheme when the trusted proxy did not provide one.
		default:
			return false
		}
	}

	requestURL := &url.URL{Scheme: requestScheme, Host: requestHost.Host}
	return strings.EqualFold(originURL.Scheme, requestURL.Scheme) &&
		strings.EqualFold(originURL.Hostname(), requestURL.Hostname()) &&
		effectiveOriginPort(originURL) == effectiveOriginPort(requestURL)
}

func effectiveOriginPort(value *url.URL) string {
	if port := value.Port(); port != "" {
		return port
	}
	if strings.EqualFold(value.Scheme, "https") {
		return "443"
	}
	return "80"
}

func isTrustedProxy(remoteAddr string, trustedProxies []*net.IPNet) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = strings.Trim(remoteAddr, "[]")
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	for _, network := range trustedProxies {
		if network != nil && network.Contains(ip) {
			return true
		}
	}
	return false
}

func requestLogger(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			wrapped := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			started := time.Now()
			next.ServeHTTP(wrapped, r)
			logger.Info("http request completed", "request_id", middleware.GetReqID(r.Context()), "method", r.Method, "path", r.URL.Path, "status", wrapped.Status(), "duration_ms", time.Since(started).Milliseconds())
		})
	}
}
func recoverer(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if recovered := recover(); recovered != nil {
					logger.Error("HTTP handler panic", "request_id", middleware.GetReqID(r.Context()), "panic", recovered)
					writeError(w, r, http.StatusInternalServerError, "internal_error", "An unexpected error occurred.", nil)
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
