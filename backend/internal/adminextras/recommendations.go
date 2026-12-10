package adminextras

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/Quantum103/Hacss/backend/internal/events"
	"github.com/jackc/pgx/v5"
)

type recommendationRequest struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Category string `json:"category"`
	GroupID  string `json:"groupId"`
}

type reportPeriod struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type reportEvidence struct {
	Metric      string       `json:"metric"`
	Value       float64      `json:"value"`
	Unit        string       `json:"unit,omitempty"`
	Numerator   int          `json:"numerator,omitempty"`
	Denominator int          `json:"denominator,omitempty"`
	Group       string       `json:"group,omitempty"`
	Period      reportPeriod `json:"period"`
}

type reportFinding struct {
	Title       string           `json:"title"`
	Description string           `json:"description"`
	Evidence    []reportEvidence `json:"evidence,omitempty"`
}

type reportRecommendation struct {
	Reason string `json:"reason"`
	Action string `json:"action"`
}

type recommendationsReport struct {
	Summary         string                 `json:"summary"`
	Findings        []reportFinding        `json:"findings"`
	Evidence        []reportEvidence       `json:"evidence"`
	Recommendations []reportRecommendation `json:"recommendations"`
	Limitations     []string               `json:"limitations"`
	GeneratedAt     time.Time              `json:"generatedAt"`
	Model           string                 `json:"model"`
	Mode            string                 `json:"mode"`
}

type eventAggregate struct {
	ID            string
	Title         string
	Category      string
	StartsAt      time.Time
	EndsAt        time.Time
	Registrations int
	Completed     int
	Attended      int
}

type groupAggregate struct {
	ID             string
	Name           string
	Students       int
	UniqueStudents int
	Registrations  int
	Completed      int
	Attended       int
}

func (h *Handler) createRecommendations(w http.ResponseWriter, r *http.Request) {
	var body recommendationRequest
	if err := events.DecodeJSON(w, r, &body); err != nil {
		events.WriteError(w, r, err)
		return
	}

	from, to, err := parseRecommendationPeriod(body.From, body.To)
	if err != nil {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_period", err.Error(), nil))
		return
	}
	category := strings.TrimSpace(body.Category)
	if category != "" && !validRecommendationCategory(category) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_category",
			"category must be educational, sports, cultural, or career.", nil))
		return
	}
	groupID := strings.TrimSpace(body.GroupID)
	if groupID != "" && !events.IsUUID(groupID) {
		events.WriteError(w, r, events.NewAPIError(http.StatusBadRequest, "invalid_group", "groupId must be a valid UUID.", nil))
		return
	}

	report, err := h.analyze(r, from, to, category, groupID)
	if err != nil {
		events.WriteError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeData(w, http.StatusOK, report)
}

func validRecommendationCategory(category string) bool {
	switch category {
	case "educational", "sports", "cultural", "career":
		return true
	default:
		return false
	}
}

func parseRecommendationPeriod(fromValue, toValue string) (time.Time, time.Time, error) {
	from, err := parseDateBoundary(fromValue, false)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("from must be a valid date or RFC3339 timestamp")
	}
	to, err := parseDateBoundary(toValue, true)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("to must be a valid date or RFC3339 timestamp")
	}
	if to.Before(from) {
		return time.Time{}, time.Time{}, fmt.Errorf("to must not be earlier than from")
	}
	if to.Sub(from) > 366*24*time.Hour {
		return time.Time{}, time.Time{}, fmt.Errorf("the selected period must not exceed 366 days")
	}
	return from.UTC(), to.UTC(), nil
}

func parseDateBoundary(value string, end bool) (time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, fmt.Errorf("date is required")
	}
	if parsed, err := time.Parse(time.RFC3339Nano, value); err == nil {
		return parsed.UTC(), nil
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return time.Time{}, err
	}
	if end {
		return parsed.Add(24*time.Hour - time.Nanosecond).UTC(), nil
	}
	return parsed.UTC(), nil
}

func (h *Handler) analyze(r *http.Request, from, to time.Time, category, groupID string) (recommendationsReport, error) {
	ctx := r.Context()
	tx, err := h.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return recommendationsReport{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var groupName string
	if groupID != "" {
		err := tx.QueryRow(ctx, "SELECT name FROM student_groups WHERE id=$1", groupID).Scan(&groupName)
		if err == pgx.ErrNoRows {
			return recommendationsReport{}, events.NewAPIError(http.StatusNotFound, "group_not_found", "The selected group was not found.", nil)
		}
		if err != nil {
			return recommendationsReport{}, err
		}
	}

	var asOf time.Time
	if err := tx.QueryRow(ctx, "SELECT transaction_timestamp()").Scan(&asOf); err != nil {
		return recommendationsReport{}, err
	}
	var categoryArg any
	if category != "" {
		categoryArg = category
	}
	var groupArg any
	if groupID != "" {
		groupArg = groupID
	}

	eventRows, err := tx.Query(ctx,
		"SELECT e.id::text,e.title,e.category,e.starts_at,e.ends_at,"+
			"COUNT(r.id)::int,"+
			"COUNT(r.id) FILTER (WHERE e.ends_at<=$5)::int,"+
			"COUNT(r.id) FILTER (WHERE e.ends_at<=$5 AND r.attended)::int "+
			"FROM events e "+
			"LEFT JOIN registrations r ON r.event_id=e.id AND r.status='active' "+
			"AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM users ru WHERE ru.id=r.student_id "+
			"AND ru.role='student' AND ru.student_group_id=$4)) "+
			"WHERE e.status='approved' AND e.starts_at >= $1 AND e.starts_at <= $2 "+
			"AND ($3::text IS NULL OR e.category=$3) "+
			"GROUP BY e.id,e.title,e.category,e.starts_at,e.ends_at "+
			"ORDER BY e.starts_at,e.id",
		from, to, categoryArg, groupArg, asOf,
	)
	if err != nil {
		return recommendationsReport{}, err
	}
	eventsFound := make([]eventAggregate, 0)
	for eventRows.Next() {
		var item eventAggregate
		if err := eventRows.Scan(&item.ID, &item.Title, &item.Category, &item.StartsAt, &item.EndsAt,
			&item.Registrations, &item.Completed, &item.Attended); err != nil {
			eventRows.Close()
			return recommendationsReport{}, err
		}
		eventsFound = append(eventsFound, item)
	}
	if err := eventRows.Err(); err != nil {
		eventRows.Close()
		return recommendationsReport{}, err
	}
	eventRows.Close()

	groupRows, err := tx.Query(ctx,
		"SELECT COALESCE(g.id::text,'unassigned'),COALESCE(g.name,'Без группы'),"+
			"COUNT(DISTINCT s.id)::int,"+
			"COUNT(DISTINCT s.id) FILTER (WHERE e.id IS NOT NULL)::int,"+
			"COUNT(e.id)::int,"+
			"COUNT(e.id) FILTER (WHERE e.ends_at<=$5)::int,"+
			"COUNT(e.id) FILTER (WHERE e.ends_at<=$5 AND r.attended)::int "+
			"FROM users s LEFT JOIN student_groups g ON g.id=s.student_group_id "+
			"LEFT JOIN registrations r ON r.student_id=s.id AND r.status='active' "+
			"LEFT JOIN events e ON e.id=r.event_id AND e.status='approved' "+
			"AND e.starts_at >= $1 AND e.starts_at <= $2 "+
			"AND ($3::text IS NULL OR e.category=$3) "+
			"WHERE s.role='student' AND ($4::uuid IS NULL OR s.student_group_id=$4) "+
			"GROUP BY COALESCE(g.id::text,'unassigned'),COALESCE(g.name,'Без группы') "+
			"ORDER BY COALESCE(g.name,'Без группы')",
		from, to, categoryArg, groupArg, asOf,
	)
	if err != nil {
		return recommendationsReport{}, err
	}
	groupsFound := make([]groupAggregate, 0)
	for groupRows.Next() {
		var item groupAggregate
		if err := groupRows.Scan(&item.ID, &item.Name, &item.Students, &item.UniqueStudents,
			&item.Registrations, &item.Completed, &item.Attended); err != nil {
			groupRows.Close()
			return recommendationsReport{}, err
		}
		groupsFound = append(groupsFound, item)
	}
	if err := groupRows.Err(); err != nil {
		groupRows.Close()
		return recommendationsReport{}, err
	}
	groupRows.Close()

	if err := tx.Commit(ctx); err != nil {
		return recommendationsReport{}, err
	}
	return buildRecommendationsReport(from, to, groupName, eventsFound, groupsFound, asOf), nil
}

func buildRecommendationsReport(from, to time.Time, groupName string, eventRows []eventAggregate, groupRows []groupAggregate, generatedAt time.Time) recommendationsReport {
	period := reportPeriod{From: from.Format("2006-01-02"), To: to.Format("2006-01-02")}
	report := recommendationsReport{
		Findings:        make([]reportFinding, 0),
		Evidence:        make([]reportEvidence, 0),
		Recommendations: make([]reportRecommendation, 0),
		Limitations: []string{
			"Анализ использует только одобренные мероприятия, активные регистрации и сохранённые отметки посещения.",
			"Автоматические правила описывают наблюдаемые различия и динамику, но не устанавливают причины или причинно-следственные связи.",
			"Результат не является ответом языковой модели: используются детерминированные SQL-агрегаты и правила.",
		},
		GeneratedAt: generatedAt.UTC(),
		Model:       "campusflow-rules-v1",
		Mode:        "rules_based_analytics",
	}

	totalRegistrations, totalCompleted, totalAttended := 0, 0, 0
	monthCounts := make(map[string]int)
	categoryCounts := make(map[string]int)
	categoryEvents := make(map[string]int)
	for _, item := range eventRows {
		totalRegistrations += item.Registrations
		totalCompleted += item.Completed
		totalAttended += item.Attended
		month := item.StartsAt.Format("2006-01")
		monthCounts[month] += item.Registrations
		categoryCounts[item.Category] += item.Registrations
		categoryEvents[item.Category]++
	}

	scope := "в колледже"
	if groupName != "" {
		scope = "в группе «" + groupName + "»"
	}
	if len(eventRows) == 0 {
		report.Summary = "За выбранный период " + scope + " не найдено одобренных мероприятий с подходящими параметрами."
		report.Findings = append(report.Findings, reportFinding{
			Title:       "Недостаточно данных для выводов",
			Description: "В выбранном периоде нет мероприятий, по которым можно построить сравнение. Измените период или фильтры.",
		})
	} else {
		report.Summary = fmt.Sprintf("За период %s — %s %s: %d одобренных мероприятий и %d активных регистраций.",
			period.From, period.To, scope, len(eventRows), totalRegistrations)
	}
	report.Evidence = append(report.Evidence,
		reportEvidence{Metric: "Одобренные мероприятия", Value: float64(len(eventRows)), Unit: "мероприятий", Period: period},
		reportEvidence{Metric: "Активные регистрации", Value: float64(totalRegistrations), Unit: "регистраций", Period: period},
	)
	if totalCompleted > 0 {
		rate := percentage(totalAttended, totalCompleted)
		evidence := reportEvidence{
			Metric: "Посещаемость завершённых мероприятий", Value: rate, Unit: "%",
			Numerator: totalAttended, Denominator: totalCompleted, Period: period,
		}
		report.Evidence = append(report.Evidence, evidence)
		report.Findings = append(report.Findings, reportFinding{
			Title:       "Общий уровень посещаемости",
			Description: fmt.Sprintf("Посещение отмечено для %d из %d активных регистраций на завершившиеся мероприятия (%.1f%%).", totalAttended, totalCompleted, rate),
			Evidence:    []reportEvidence{evidence},
		})
	} else if len(eventRows) > 0 {
		evidence := reportEvidence{
			Metric: "Активные регистрации на завершившиеся мероприятия",
			Value:  0, Unit: "регистраций", Period: period,
		}
		report.Evidence = append(report.Evidence, evidence)
		report.Findings = append(report.Findings, reportFinding{
			Title:       "Нет завершённых регистраций для расчёта посещаемости",
			Description: "В выбранном периоде нет завершившихся мероприятий с активными регистрациями, поэтому показатель посещаемости не рассчитывается.",
			Evidence:    []reportEvidence{evidence},
		})
	}

	type categoryStat struct {
		category              string
		events, registrations int
	}
	categories := make([]categoryStat, 0, len(categoryCounts))
	for category, registrations := range categoryCounts {
		categories = append(categories, categoryStat{category: category, events: categoryEvents[category], registrations: registrations})
	}
	sort.Slice(categories, func(i, j int) bool {
		if categories[i].registrations == categories[j].registrations {
			return categories[i].category < categories[j].category
		}
		return categories[i].registrations > categories[j].registrations
	})
	if len(categories) > 0 && categories[0].registrations > 0 {
		top := categories[0]
		name := categoryLabel(top.category)
		evidence := reportEvidence{
			Metric: "Регистрации в категории «" + name + "»", Value: float64(top.registrations),
			Unit: "регистраций", Period: period,
		}
		report.Evidence = append(report.Evidence, evidence)
		report.Findings = append(report.Findings, reportFinding{
			Title:       "Самая популярная категория",
			Description: fmt.Sprintf("На категорию «%s» приходится %d активных регистраций в %d мероприятиях.", name, top.registrations, top.events),
			Evidence:    []reportEvidence{evidence},
		})
		report.Recommendations = append(report.Recommendations, reportRecommendation{
			Reason: fmt.Sprintf("В категории «%s» зафиксировано больше всего активных регистраций (%d).", name, top.registrations),
			Action: "При планировании следующей программы можно включить ещё одно мероприятие этой категории и затем сравнить фактическую посещаемость.",
		})
	}

	lowAttendance := make([]eventAggregate, 0)
	for _, item := range eventRows {
		if item.Completed >= 5 && percentage(item.Attended, item.Completed) < 50 {
			lowAttendance = append(lowAttendance, item)
		}
	}
	sort.Slice(lowAttendance, func(i, j int) bool {
		return percentage(lowAttendance[i].Attended, lowAttendance[i].Completed) <
			percentage(lowAttendance[j].Attended, lowAttendance[j].Completed)
	})
	if len(lowAttendance) > 0 {
		lowAttendanceEvidence := make([]reportEvidence, 0, len(lowAttendance))
		for _, item := range lowAttendance {
			if len(lowAttendance) > 3 && len(report.Evidence) >= 8 {
				break
			}
			rate := percentage(item.Attended, item.Completed)
			evidence := reportEvidence{
				Metric: "Посещаемость: " + item.Title, Value: rate, Unit: "%",
				Numerator: item.Attended, Denominator: item.Completed, Period: period,
			}
			report.Evidence = append(report.Evidence, evidence)
			lowAttendanceEvidence = append(lowAttendanceEvidence, evidence)
		}
		first := lowAttendance[0]
		rate := percentage(first.Attended, first.Completed)
		report.Findings = append(report.Findings, reportFinding{
			Title:       "Низкая посещаемость отдельных мероприятий",
			Description: fmt.Sprintf("У мероприятия «%s» посещаемость составила %.1f%% (%d из %d). Порог для этого сигнала — ниже 50%% при не менее чем 5 активных регистрациях.", first.Title, rate, first.Attended, first.Completed),
			Evidence:    lowAttendanceEvidence,
		})
		report.Recommendations = append(report.Recommendations, reportRecommendation{
			Reason: fmt.Sprintf("Для мероприятия «%s» отмечено %d посещений из %d активных регистраций (%.1f%%). Эти данные сами по себе не объясняют причину.", first.Title, first.Attended, first.Completed, rate),
			Action: "Проверить расписание, место и формат мероприятия по обратной связи участников; не делать вывод о причине только по статистике посещаемости.",
		})
	}

	eligibleGroups := make([]groupAggregate, 0)
	for _, item := range groupRows {
		if item.Students >= 5 {
			eligibleGroups = append(eligibleGroups, item)
		}
	}
	if len(eligibleGroups) >= 2 && groupName == "" {
		sort.Slice(eligibleGroups, func(i, j int) bool {
			return engagement(eligibleGroups[i]) < engagement(eligibleGroups[j])
		})
		low, high := eligibleGroups[0], eligibleGroups[len(eligibleGroups)-1]
		gap := engagement(high) - engagement(low)
		if gap >= 10 {
			lowEvidence := reportEvidence{
				Metric: "Доля зарегистрировавшихся студентов", Value: engagement(low), Unit: "%",
				Numerator: low.UniqueStudents, Denominator: low.Students, Group: low.Name, Period: period,
			}
			highEvidence := reportEvidence{
				Metric: "Доля зарегистрировавшихся студентов", Value: engagement(high), Unit: "%",
				Numerator: high.UniqueStudents, Denominator: high.Students, Group: high.Name, Period: period,
			}
			report.Evidence = append(report.Evidence, lowEvidence, highEvidence)
			report.Findings = append(report.Findings, reportFinding{
				Title:       "Различия активности между группами",
				Description: fmt.Sprintf("Доля студентов с хотя бы одной активной регистрацией: %s — %.1f%%, %s — %.1f%%.", low.Name, engagement(low), high.Name, engagement(high)),
				Evidence:    []reportEvidence{lowEvidence, highEvidence},
			})
			report.Recommendations = append(report.Recommendations, reportRecommendation{
				Reason: fmt.Sprintf("Между группами «%s» и «%s» зафиксирована разница %.1f процентного пункта по доле студентов с регистрациями.", low.Name, high.Name, gap),
				Action: "Сравнить доступность анонсов и расписание мероприятий для групп. Показатель не объясняет, почему активность различается.",
			})
		}
	}

	months := make([]string, 0, len(monthCounts))
	for month := range monthCounts {
		months = append(months, month)
	}
	sort.Strings(months)
	if len(months) >= 2 {
		firstMonth, lastMonth := months[0], months[len(months)-1]
		firstCount, lastCount := monthCounts[firstMonth], monthCounts[lastMonth]
		delta := lastCount - firstCount
		if delta != 0 {
			firstEvidence := reportEvidence{
				Metric: "Регистрации за " + firstMonth, Value: float64(firstCount), Unit: "регистраций", Period: period,
			}
			lastEvidence := reportEvidence{
				Metric: "Регистрации за " + lastMonth, Value: float64(lastCount), Unit: "регистраций", Period: period,
			}
			report.Evidence = append(report.Evidence, firstEvidence, lastEvidence)
			report.Findings = append(report.Findings, reportFinding{
				Title:       "Изменение количества регистраций",
				Description: fmt.Sprintf("Количество активных регистраций по месяцу начала мероприятия изменилось с %d (%s) до %d (%s).", firstCount, firstMonth, lastCount, lastMonth),
				Evidence:    []reportEvidence{firstEvidence, lastEvidence},
			})
			direction := "снизилось"
			if delta > 0 {
				direction = "увеличилось"
			}
			report.Recommendations = append(report.Recommendations, reportRecommendation{
				Reason: fmt.Sprintf("Между %s и %s количество регистраций %s на %d.", firstMonth, lastMonth, direction, abs(delta)),
				Action: "Проверить динамику на более длинном интервале и сопоставить её с календарём мероприятий; не считать изменение доказательством эффекта конкретной причины.",
			})
		}
	}

	if len(eventRows) > 0 {
		report.Limitations = append(report.Limitations,
			"Сигнал низкой посещаемости формируется только для мероприятий с минимум 5 активными регистрациями и порогом ниже 50%.",
			"Сравнение групп исключает группы менее чем с 5 студентами; при фильтре одной группы межгрупповое сравнение не выполняется.",
		)
	}
	return report
}

func percentage(numerator, denominator int) float64 {
	if denominator == 0 {
		return 0
	}
	return float64(numerator) * 100 / float64(denominator)
}

func engagement(item groupAggregate) float64 {
	if item.Students == 0 {
		return 0
	}
	return percentage(item.UniqueStudents, item.Students)
}

func categoryLabel(category string) string {
	switch category {
	case "educational":
		return "Учебные"
	case "sports":
		return "Спортивные"
	case "cultural":
		return "Культурные"
	case "career":
		return "Карьерные"
	default:
		return category
	}
}

func abs(value int) int {
	if value < 0 {
		return -value
	}
	return value
}
