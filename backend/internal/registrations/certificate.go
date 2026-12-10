package registrations

import (
	"bytes"
	"html/template"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Quantum103/Hacss/backend/internal/auth"
	"github.com/Quantum103/Hacss/backend/internal/events"
)

var certificateSVG = template.Must(template.New("certificate").Parse(`<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="{{.Height}}" viewBox="0 0 1120 {{.Height}}" role="img" aria-labelledby="title">
<title id="title">Сертификат об участии</title>
<rect width="1120" height="{{.Height}}" fill="#100e18"/>
<rect x="36" y="36" width="1048" height="{{.FrameHeight}}" rx="12" fill="none" stroke="#7d649b" stroke-width="2"/>
<path d="M470 131h180" stroke="#d3a9ff" stroke-width="4"/>
<g fill="#f2eaf9" text-anchor="middle" font-family="Consolas, DejaVu Sans Mono, monospace">
  <text x="560" y="104" fill="#d3a9ff" font-size="21">АФИША КОЛЛЕДЖА</text>
  <text x="560" y="202" font-size="46" font-weight="bold">Сертификат об участии</text>
  <text x="560" y="274" font-size="23">Посещение мероприятия подтверждено</text>
  <text x="560" y="341" font-size="40" font-weight="bold">{{range $index, $line := .Name}}<tspan x="560" dy="{{if $index}}47{{else}}0{{end}}">{{$line}}</tspan>{{end}}</text>
  <text x="560" y="{{.EventY}}" font-size="31">{{range $index, $line := .Event}}<tspan x="560" dy="{{if $index}}38{{else}}0{{end}}">{{$line}}</tspan>{{end}}</text>
  <text x="560" y="{{.DateY}}" fill="#d3a9ff" font-size="23">{{.Date}} · МСК</text>
</g>
</svg>`))

func (h *Handler) downloadCertificate(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	principal, _ := auth.PrincipalFromContext(r.Context())
	eventID, err := parseEventID(r)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	certificate, err := h.service.Certificate(r.Context(), eventID, principal.ID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	document, err := renderCertificate(certificate)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="certificate.svg"`)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	_, _ = w.Write(document)
}

func renderCertificate(c Certificate) ([]byte, error) {
	name := wrapCertificateText(c.StudentName, 36)
	title := wrapCertificateText(c.EventTitle, 43)
	eventY := 411 + 47*(len(name)-1)
	dateY := eventY + 38*(len(title)-1) + 60
	height := dateY + 111
	var buffer bytes.Buffer
	err := certificateSVG.Execute(&buffer, struct {
		Name, Event                        []string
		Date                               string
		EventY, DateY, Height, FrameHeight int
	}{
		Name: name, Event: title, Date: c.StartsAt.In(time.FixedZone("MSK", 3*60*60)).Format("02.01.2006"),
		EventY: eventY, DateY: dateY, Height: height, FrameHeight: height - 72,
	})
	return buffer.Bytes(), err
}

func wrapCertificateText(text string, limit int) []string {
	var lines []string
	var line string
	for _, word := range strings.Fields(text) {
		if line != "" && utf8.RuneCountInString(line)+1+utf8.RuneCountInString(word) > limit {
			lines = append(lines, line)
			line = ""
		}
		runes := []rune(word)
		for len(runes) > limit {
			lines = append(lines, string(runes[:limit]))
			runes = runes[limit:]
		}
		if line != "" {
			line += " "
		}
		line += string(runes)
	}
	if line != "" {
		lines = append(lines, line)
	}
	return lines
}
