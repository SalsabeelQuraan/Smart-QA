/* Smart QA - public/js/i18n-ar.js
   Translates dashboard pages to Arabic at run time (dictionary + patterns).
   Open any page with ?i18ndebug=1 and run i18nMissing() in the Console to list what is still English. */
(function () {
  "use strict";

  var DICT = {
    All: "الكل",
    "All Types": "كل الأنواع",
    "All Statuses": "كل الحالات",
    "All Items": "كل العناصر",
    "All Sections": "كل الأقسام",
    "All Badges": "كل الشارات",
    "All Risk Levels": "كل مستويات الخطر",
    "All courses": "كل المقررات",
    Cancel: "إلغاء",
    Save: "حفظ",
    Close: "إغلاق",
    Delete: "حذف",
    Download: "تنزيل",
    Retry: "إعادة المحاولة",
    Open: "فتح",
    Done: "تم",
    Pending: "قيد الانتظار",
    Ready: "جاهز",
    Failed: "فشل",
    "Generating…": "جارٍ الإنشاء…",
    Analyzed: "تم تحليله",
    Flagged: "مُعلَّم",
    Analyze: "تحليل",
    Actions: "إجراءات",
    Action: "إجراء",
    Status: "الحالة",
    Type: "النوع",
    Course: "المقرر",
    Uploaded: "تاريخ الرفع",
    Document: "المستند",
    Format: "الصيغة",
    Generated: "تاريخ الإنشاء",
    Report: "التقرير",
    Good: "جيد",
    Review: "مراجعة",
    "Needs work": "يحتاج تحسين",
    "Needs Work": "يحتاج تحسين",
    Students: "الطلاب",
    Student: "الطالب",
    Week: "الأسبوع",
    Weight: "الوزن",
    Score: "العلامة",
    Date: "التاريخ",
    Today: "اليوم",
    Tomorrow: "غداً",
    Peak: "الذروة",
    Average: "المتوسط",
    Latest: "الأحدث",
    "Load more": "تحميل المزيد",
    Sun: "الأحد",
    Mon: "الاثنين",
    Tue: "الثلاثاء",
    Wed: "الأربعاء",
    Thu: "الخميس",
    Fri: "الجمعة",
    Sat: "السبت",
    Recommendation: "توصية",
    "Smart Recommendation": "توصية ذكية",
    "View all": "عرض الكل",
    Low: "منخفض",
    Medium: "متوسط",
    High: "عالٍ",
    "Manage assessments": "إدارة التقييمات",
    "Re-analyze": "إعادة التحليل",
    "Plan study": "خطّط للدراسة",
    "Assessment deleted.": "تم حذف التقييم.",
    "No assessments yet.": "لا توجد تقييمات بعد.",

    // ---- professor dashboard ----
    "Professor Dashboard": "لوحة الأستاذ",
    "Export QA Report (PDF)": "تصدير تقرير الجودة (PDF)",
    "Refresh Data": "تحديث البيانات",
    "Add Course": "إضافة مقرر",
    Courses: "المقررات",
    "Semester Workload Intensity (Weeks 1–16)":
      "كثافة عبء الفصل (الأسابيع 1–16)",
    "Assignment dates and assessment clusters per day.":
      "مواعيد الواجبات وتجمّعات التقييم.",
    "Semester Stress & Cognitive Curve": "منحنى الضغط والجهد الذهني للفصل",
    "Critical (75–100)": "حرج (75–100)",
    "Attention (50–75)": "انتباه (50–75)",
    "Optimal (0–50)": "مثالي (0–50)",
    "CLO Alignment Audit": "تدقيق مواءمة مخرجات التعلّم",
    "Early QA Alerts": "تنبيهات الجودة المبكرة",
    "Quality score": "درجة الجودة",
    "Average across courses": "المتوسط عبر المقررات",
    "Peak workload": "ذروة العبء",
    "Highest week": "أعلى أسبوع",
    "Enrolled in selected courses": "المسجّلون في المقررات المحددة",
    "At-risk students": "الطلاب المعرّضون للخطر",
    "Needs follow-up": "يحتاجون متابعة",
    "Overloaded weeks": "أسابيع الضغط الزائد",
    "No courses found.": "لا توجد مقررات.",
    "No CLO data yet.": "لا توجد بيانات للمخرجات بعد.",
    "No alerts. All good.": "لا توجد تنبيهات.",
    "No recommendations right now.": "لا توجد توصيات حالياً.",
    "Enter grades": "إدخال العلامات",
    Attendance: "الحضور",
    "Add assessment": "إضافة تقييم",
    "Set CLOs": "تحديد المخرجات",
    Announce: "إعلان",
    Resources: "المصادر",
    "Dashboard updated.": "تم تحديث اللوحة.",
    "Heavy workload": "عبء ثقيل",

    // ---- professor modals ----
    "Course code (for example CS301)": "رمز المقرر (مثال CS301)",
    "Course name": "اسم المقرر",
    "Term (for example Fall 2026)": "الفصل (مثال Fall 2026)",
    Create: "إنشاء",
    "Course created": "تم إنشاء المقرر",
    "Give this join code to your students:": "أعطِ هذا الكود لطلابك:",
    "Title (for example Midterm Exam)": "العنوان (مثال امتحان نصفي)",
    Assignment: "واجب",
    Quiz: "اختبار قصير",
    Exam: "امتحان",
    "Due date": "تاريخ التسليم",
    "Weight (% of the grade)": "الوزن (% من العلامة)",
    "Lecture date": "تاريخ المحاضرة",
    "Announcement to all students": "إعلان لكل الطلاب",
    Title: "العنوان",
    Message: "الرسالة",
    Send: "إرسال",
    Upload: "رفع",
    "Add resource": "إضافة مصدر",
    "Delete course": "حذف المقرر",
    "Leave course": "الانسحاب من المقرر",
    "Join a course": "الانضمام لمقرر",
    Join: "انضم",
    Leave: "انسحب",
    "Your uploaded resources": "المصادر التي رفعتها",
    "This item comes from your professor.": "هذا العنصر قادم من أستاذ المقرر.",
    "From course schedule": "من جدول المقرر",

    // ---- documents ----
    "Course Documents": "مستندات المقرر",
    "Analyze Pending": "تحليل المعلّقة",
    "Upload Document": "رفع مستند",
    "Upload Center": "مركز الرفع",
    "Drag & drop files here, or click to browse":
      "اسحب الملفات وأفلتها هنا أو اضغط للتصفح",
    "PDF, DOCX, PPTX — up to 20 MB each":
      "PDF وDOCX وPPTX — حتى 20 ميغابايت للملف",
    Syllabus: "الخطة الدراسية",
    "Lecture Slides": "شرائح المحاضرات",
    "Exam / Quiz": "امتحان / اختبار",
    Lecture: "محاضرة",
    "Document Library": "مكتبة المستندات",
    "Search documents...": "ابحث في المستندات...",
    "Document Details": "تفاصيل المستند",
    Documents: "المستندات",
    "Select a document to see its analysis summary.":
      "اختر مستنداً لعرض ملخص تحليله.",
    "Coverage by Type": "التغطية حسب النوع",
    "Document Issues": "مشكلات المستندات",
    "No documents found.": "لا توجد مستندات.",
    "No issues found.": "لا توجد مشكلات.",
    "Analyze now": "حلّل الآن",
    "Not analyzed yet.": "لم يُحلَّل بعد.",
    "Pages / slides": "الصفحات / الشرائح",
    "CLOs detected": "المخرجات المكتشفة",
    "Set topics": "تحديد المواضيع",
    "Set syllabus topics": "تحديد مواضيع الخطة الدراسية",
    "Topics saved.": "تم حفظ المواضيع.",
    "Suitability & Design": "الملاءمة والتصميم",
    "Course level": "مستوى المقرر",
    "Slides per session": "شرائح لكل محاضرة",
    "Avg. words / slide": "متوسط الكلمات / شريحة",
    "Avg. readability": "متوسط سهولة القراءة",
    "Weeks with content": "أسابيع فيها محتوى",
    "Slides with examples": "شرائح فيها أمثلة",
    "Design score": "درجة التصميم",
    "Fonts used": "الخطوط المستخدمة",
    "Small text (<14pt)": "نص صغير (أقل من 14pt)",
    "Slides with visuals": "شرائح فيها صور/رسومات",
    "Over-emphasised": "مبالغ فيه",
    "Content is recall-heavy": "المحتوى يغلب عليه التذكّر",
    "Too few examples": "أمثلة قليلة",
    "Inconsistent design": "تصميم غير موحّد",

    // ---- exam analysis ----
    "Exam & Quiz Quality Analysis": "تحليل جودة الامتحانات والاختبارات",
    "Score Distribution": "توزيع الدرجات",
    "Number of students per score range.": "عدد الطلاب في كل مدى درجات.",
    "Difficulty vs. Discrimination": "الصعوبة مقابل التمييز",
    "Question-Level Analysis": "تحليل على مستوى السؤال",
    "Filter questions...": "تصفية الأسئلة...",
    Problematic: "إشكالي",
    Question: "السؤال",
    CLO: "المخرج",
    "Bloom Level": "مستوى بلوم",
    Difficulty: "الصعوبة",
    Discrimination: "التمييز",
    "Avg. Time": "متوسط الوقت",
    Quality: "الجودة",
    "Bloom's Taxonomy Balance": "توازن تصنيف بلوم",
    "CLO Coverage": "تغطية المخرجات",
    "Distractor Analysis": "تحليل المموّهات",
    "Quality Flags": "ملاحظات الجودة",
    "Class average": "متوسط الصف",
    "Good items": "أسئلة جيدة",
    "Avg. difficulty": "متوسط الصعوبة",
    "Avg. discrimination": "متوسط التمييز",
    Mean: "المتوسط",
    Median: "الوسيط",
    "Std. deviation": "الانحراف المعياري",
    "Pass rate": "نسبة النجاح",
    "Below pass": "أقل من النجاح",
    Pass: "نجاح",
    Remember: "تذكّر",
    Understand: "فهم",
    Apply: "تطبيق",
    Evaluate: "تقويم",
    "High discrimination": "تمييز عالٍ",
    "Low discrimination": "تمييز منخفض",
    "Easy →": "أسهل ←",
    Settings: "الإعدادات",
    "Course settings": "إعدادات المقرر",
    "Lectures per week": "عدد المحاضرات أسبوعياً",
    "Auto (from course code)": "تلقائي (من رمز المقرر)",
    "Settings saved.": "تم حفظ الإعدادات.",

    // ---- lecture analysis ----
    "Lecture Content Analysis": "تحليل محتوى المحاضرات",
    "Syllabus Topic Coverage": "تغطية مواضيع الخطة",
    Covered: "مغطّى",
    Partial: "جزئي",
    Missing: "ناقص",
    "Weekly Content Load vs. Lecture Time":
      "عبء المحتوى الأسبوعي مقابل وقت المحاضرة",
    "Overloaded (75–100)": "مثقل (75–100)",
    "Dense (50–75)": "كثيف (50–75)",
    "Balanced (0–50)": "متوازن (0–50)",
    "Section-Level Analysis": "تحليل على مستوى القسم",
    "Filter sections...": "تصفية الأقسام...",
    "Section / Topic": "القسم / الموضوع",
    CLOs: "المخرجات",
    Slides: "الشرائح",
    Density: "الكثافة",
    Readability: "سهولة القراءة",
    "Content Type Mix": "تنوّع المحتوى",
    "Content Issues": "مشكلات المحتوى",
    "Topic coverage": "تغطية المواضيع",
    "CLO alignment": "مواءمة المخرجات",
    "Avg. density": "متوسط الكثافة",
    "Good sections": "أقسام جيدة",

    // ---- recommendations ----
    "Smart Recommendations": "التوصيات الذكية",
    "Rule-Based Engine": "مبني على قواعد ثابتة",
    "Export Plan (PDF)": "تصدير الخطة (PDF)",
    "Apply All High Priority": "تطبيق كل الأولوية العالية",
    "Recommended Actions": "الإجراءات الموصى بها",
    "Search recommendations...": "ابحث في التوصيات...",
    "Sort: Priority": "ترتيب: الأولوية",
    "Sort: Impact": "ترتيب: الأثر",
    "Sort: Effort (low first)": "ترتيب: الجهد (الأقل أولاً)",
    "Projected Impact": "الأثر المتوقع",
    "By Category": "حسب الفئة",
    "Applied Changes": "التغييرات المطبّقة",
    Dismiss: "تجاهل",
    Undo: "تراجع",
    "Open actions": "إجراءات مفتوحة",
    "High priority": "أولوية عالية",
    "Avg. impact": "متوسط الأثر",
    "Nothing applied yet.": "لم يُطبَّق شيء بعد.",
    Impact: "الأثر",
    Workload: "العبء",
    Assessment: "التقييم",
    Content: "المحتوى",
    "CLO Alignment": "مواءمة المخرجات",
    "Student Support": "دعم الطلاب",

    // ---- reports ----
    Reports: "التقارير",
    "Schedule Report": "جدولة تقرير",
    "New Report": "تقرير جديد",
    "Report Templates": "قوالب التقارير",
    "Generated Reports": "التقارير المُنشأة",
    "Search reports...": "ابحث في التقارير...",
    "Report Builder": "منشئ التقارير",
    "Generate Report": "إنشاء التقرير",
    "Scheduled Reports": "التقارير المجدولة",
    "Accreditation Readiness": "الجاهزية للاعتماد",
    "Course Quality": "جودة المقرر",
    "Exam Analysis": "تحليل الامتحانات",
    "Student Risk": "مخاطر الطلاب",
    "ABET Summary": "ملخص ABET",
    "Include sections": "الأقسام المضمّنة",
    "Executive summary": "الملخص التنفيذي",
    "Workload analysis": "تحليل العبء",
    "Assessment quality": "جودة التقييم",
    "Student performance": "أداء الطلاب",
    Recommendations: "التوصيات",
    "CLO mapping matrix": "مصفوفة ربط المخرجات",
    "Coverage gaps": "فجوات التغطية",
    "Item analysis": "تحليل الفقرات",
    "Risk factors": "عوامل الخطر",
    Interventions: "التدخلات",
    Trends: "الاتجاهات",

    // ---- risk ----
    "Student Workload & Risk": "عبء الطلاب والمخاطر",
    "Early Warning Active": "الإنذار المبكر فعّال",
    "Export Risk Report": "تصدير تقرير المخاطر",
    "Notify High-Risk": "إشعار عالي الخطر",
    "Workload vs. Performance": "العبء مقابل الأداء",
    "At-Risk Students": "الطلاب المعرّضون للخطر",
    "Search by name or ID...": "ابحث بالاسم أو الرقم...",
    "Risk Score": "درجة الخطر",
    "Grade Avg.": "متوسط العلامة",
    Trend: "الاتجاه",
    Level: "المستوى",
    "Risk Distribution": "توزيع المخاطر",
    "Top Risk Factors": "أبرز عوامل الخطر",
    "Early Warning Alerts": "تنبيهات الإنذار المبكر",
    "High risk": "خطر عالٍ",
    "At-risk share": "نسبة المعرّضين",
    "Avg. workload": "متوسط العبء",
    "Avg. attendance": "متوسط الحضور",
    "Heavy weekly workload": "عبء أسبوعي ثقيل",
    "Low attendance": "حضور منخفض",
    "Declining grade trend": "تراجع في العلامات",
    "Low grade average": "متوسط علامات منخفض",
    "No students match your filters.": "لا يوجد طلاب مطابقون.",
    "High grade": "علامة مرتفعة",
    "Low grade": "علامة منخفضة",
    "Heavy workload →": "عبء ثقيل ←",
    "Set syllabus topics first": "حدّد مواضيع الخطة الدراسية أولاً",
    "Notify student": "إشعار الطالب",
    Notified: "تم الإشعار",
    "All high-risk students were already notified.":
      "تم إشعار جميع الطلاب المعرّضين لخطر عالٍ مسبقاً.",
    "Could not send the notification.": "تعذّر إرسال الإشعار.",
    "Intervention saved.": "تم حفظ التدخل.",
    "Could not save the intervention.": "تعذّر حفظ التدخل.",
    "Risk report exported.": "تم تصدير تقرير المخاطر.",
    "Nothing to export.": "لا يوجد شيء للتصدير.",

    // ---- student dashboard ----
    "Student Dashboard": "لوحة الطالب",
    "Open Planner": "فتح المخطط",
    "My Workload (Weeks 1–16)": "عبئي الدراسي (الأسابيع 1–16)",
    "Assignments, quizzes and exams across all your courses.":
      "الواجبات والاختبارات والامتحانات في كل مقرراتك.",
    "Performance Trend": "اتجاه الأداء",
    "Excellent (85–100)": "ممتاز (85–100)",
    "Good (70–85)": "جيد (70–85)",
    "Needs attention (0–70)": "يحتاج انتباه (0–70)",
    "Course Progress": "تقدّم المقررات",
    "All courses →": "كل المقررات ←",
    "Upcoming Deadlines": "المواعيد القادمة",
    "Current Grades": "الدرجات الحالية",
    "Study Time by Course": "وقت الدراسة حسب المقرر",
    "Latest Achievements": "أحدث الإنجازات",
    "View all →": "عرض الكل ←",
    "Average grade": "المتوسط العام",
    "This week": "هذا الأسبوع",
    "Due in 7 days": "مستحق خلال 7 أيام",
    "Term progress": "تقدّم الفصل",
    "No upcoming deadlines.": "لا توجد مواعيد قادمة.",
    "No grades yet.": "لا توجد علامات بعد.",
    "Hours / wk": "ساعات / أسبوع",
    "Best week": "أفضل أسبوع",

    // ---- courses ----
    "My Courses": "مقرراتي",
    "Search courses...": "ابحث في المقررات...",
    "List View": "عرض قائمة",
    "Grid View": "عرض شبكة",
    "Join Course": "الانضمام لمقرر",
    "Enrolled Courses": "المقررات المسجّلة",
    "Weekly Schedule": "الجدول الأسبوعي",
    "Course Details": "تفاصيل المقرر",
    "Select a course to see its details.": "اختر مقرراً لعرض تفاصيله.",
    "Learning Outcomes Progress": "تقدّم مخرجات التعلّم",
    Announcements: "الإعلانات",
    Active: "نشط",
    Completed: "مكتمل",
    "Active courses": "المقررات النشطة",
    Instructor: "المدرّس",
    Credits: "الساعات",
    Room: "القاعة",
    Schedule: "الجدول",
    "Current grade": "الدرجة الحالية",
    "No announcements.": "لا توجد إعلانات.",
    "Due this week": "مستحق هذا الأسبوع",

    // ---- planner ----
    "Study Planner": "مخطط الدراسة",
    "Auto-Plan Week": "تخطيط الأسبوع تلقائياً",
    "Add Task": "إضافة مهمة",
    Study: "دراسة",
    Deadline: "موعد تسليم",
    "This Week": "هذا الأسبوع",
    "My Tasks": "مهامي",
    "Search tasks...": "ابحث في المهام...",
    "Focus Timer": "مؤقت التركيز",
    Start: "ابدأ",
    Pause: "إيقاف مؤقت",
    Resume: "استئناف",
    Reset: "إعادة ضبط",
    "Daily Study Load": "عبء الدراسة اليومي",
    "Planned Time by Course": "الوقت المخطط حسب المقرر",
    "New Task": "مهمة جديدة",
    "Task title": "عنوان المهمة",
    "Study session": "جلسة دراسة",
    "Assignment deadline": "موعد تسليم واجب",
    "Save Task": "حفظ المهمة",
    "Planned study": "الدراسة المخططة",
    Overdue: "متأخرة",
    "Free day": "يوم فارغ",
    "No task selected": "لم تُختر مهمة",

    // ---- student exams ----
    "My Exams": "امتحاناتي",
    "Export Schedule": "تصدير الجدول",
    "Plan Study Time": "تخطيط وقت الدراسة",
    "Upcoming Exams & Quizzes": "الامتحانات والاختبارات القادمة",
    Exams: "الامتحانات",
    Quizzes: "الاختبارات القصيرة",
    "Past Results": "النتائج السابقة",
    "Filter exams...": "تصفية الامتحانات...",
    "Your Score": "علامتك",
    "Class Avg.": "متوسط الصف",
    Result: "النتيجة",
    "Score Trend vs. Class Average": "اتجاه علاماتك مقابل متوسط الصف",
    "Strengths & Weak Topics": "نقاط القوة والضعف",
    "Learning Outcomes Performance": "أداء مخرجات التعلّم",
    "Study Tips": "نصائح للدراسة",
    Readiness: "الجاهزية",
    Strengths: "نقاط القوة",
    "Above average": "أعلى من المتوسط",
    "Near average": "قريب من المتوسط",
    "Below average": "أقل من المتوسط",
    Upcoming: "القادمة",
    "Average score": "متوسط العلامات",
    "Vs. class average": "مقارنة بمتوسط الصف",

    // ---- grades ----
    "My Grades": "علاماتي",
    "Export Transcript (PDF)": "تصدير كشف العلامات",
    "Course Grades": "علامات المقررات",
    "Filter courses...": "تصفية المقررات...",
    "Current %": "النسبة الحالية",
    Grade: "التقدير",
    "Grade Breakdown": "تفصيل العلامة",
    Component: "المكوّن",
    Contribution: "المساهمة",
    "GPA Trend by Semester": "اتجاه المعدل حسب الفصل",
    "What-If Calculator": "حاسبة «ماذا لو»",
    Calculate: "احسب",
    "Select a course and calculate.": "اختر مقرراً ثم احسب.",
    "Target grade (%)": "العلامة المستهدفة (%)",
    "Grade Distribution": "توزيع التقديرات",
    "Grade Alerts": "تنبيهات العلامات",
    "Grading Scale": "سلّم التقديرات",
    "Term GPA": "معدل الفصل",
    "Cumulative GPA": "المعدل التراكمي",
    "Best semester": "أفضل فصل",
    "Last change": "آخر تغيّر",
    "No GPA history yet": "لا يوجد سجل معدل بعد",
    "A range": "فئة A",
    "B range": "فئة B",
    "C range": "فئة C",
    "D or below": "فئة D أو أقل",
    "View breakdown": "عرض التفصيل",
    "Select a course to see its breakdown.": "اختر مقرراً لعرض تفصيله.",
    "Select a course first.": "اختر مقرراً أولاً.",
    "Enter a target between 0 and 100.": "أدخل هدفاً بين 0 و100.",
    "Exported grades CSV.": "تم تصدير ملف العلامات CSV.",
    "Credit hours": "الساعات المعتمدة",
    "Best course": "أفضل مقرر",
    Graded: "مُقيَّم",

    // ---- resources ----
    "Learning Resources": "مصادر التعلّم",
    "Search resources...": "ابحث في المصادر...",
    "Resource Library": "مكتبة المصادر",
    "Sort: Newest": "ترتيب: الأحدث",
    "Sort: Name": "ترتيب: الاسم",
    "Sort: Most viewed": "ترتيب: الأكثر مشاهدة",
    Saved: "المحفوظة",
    "Recently Viewed": "شوهد مؤخراً",
    "Resources by Type": "المصادر حسب النوع",
    "Material Progress by Course": "تقدّم المواد حسب المقرر",
    Video: "فيديو",
    Link: "رابط",
    "Past Exam": "امتحان سابق",
    "Recommended for you": "موصى به لك",
    "Open now": "افتح الآن",
    "New this week": "جديد هذا الأسبوع",
    "No resources match your filters.": "لا توجد مصادر مطابقة.",

    // ---- achievements ----
    "My Achievements": "إنجازاتي",
    Badges: "الشارات",
    "Search badges...": "ابحث في الشارات...",
    Earned: "مكتسبة",
    "In Progress": "قيد التقدم",
    Locked: "مقفلة",
    "Study Streak": "سلسلة الدراسة",
    None: "لا شيء",
    Some: "بعض النشاط",
    "Next Goal": "الهدف التالي",
    "Recent Achievements": "الإنجازات الأخيرة",
    "Points by Category": "النقاط حسب الفئة",
    Leaderboard: "لوحة الصدارة",
    Academic: "أكاديمي",
    Planning: "تخطيط",
    Consistency: "انتظام",
    Community: "المجتمع",
    "Badges earned": "الشارات المكتسبة",
    "Total XP": "مجموع النقاط",
    "Current streak": "السلسلة الحالية",
    "Class rank": "الترتيب",
    "Longest streak": "أطول سلسلة",
    "Active days": "أيام النشاط",
    "First Steps": "الخطوات الأولى",
    "Planner Pro": "محترف التخطيط",
    "Week Warrior": "محارب الأسبوع",
    "Top Scorer": "المتفوّق",
    "Early Bird": "المبكّر",
    "Month Master": "سيّد الشهر",
    "Straight A": "امتياز متواصل",
    "Focus Master": "سيّد التركيز",
    "Comeback Kid": "العائد القوي",
    "Outcome Hunter": "صائد المخرجات",
    "Study Buddy": "رفيق الدراسة",
    "Helping Hand": "يد العون",
    "Complete your first study session.": "أكمل أول جلسة دراسة.",
    "Plan 10 study sessions in the planner.": "خطّط 10 جلسات دراسة في المخطط.",
    "Study 7 days in a row.": "ادرس 7 أيام متتالية.",
    "Score 90% or higher on an exam.": "احصل على 90% أو أكثر في امتحان.",
    "Complete 5 assignment deadlines in the planner.":
      "أنجز 5 مواعيد تسليم في المخطط.",
    "Keep a 30-day study streak.": "حافظ على سلسلة دراسة 30 يوماً.",
    "Reach 90% in three courses at once.": "حقق 90% في ثلاثة مقررات معاً.",
    "Complete 50 focus-timer sessions.": "أكمل 50 جلسة تركيز.",
    "Raise a course grade by 10 points.": "ارفع علامة مقرر 10 نقاط.",
    "Reach 80% on 6 learning outcomes.": "حقق 80% في 6 مخرجات تعلّم.",
    "Share a resource or note with your classmates.":
      "شارك مصدراً أو ملاحظة مع زملائك.",
    "Answer 5 questions from classmates.": "أجب عن 5 أسئلة من زملائك.",

    // ---- community ----
    "Ask questions and share study material with your classmates.":
      "اسأل وشارك مواد الدراسة مع زملائك.",
    "Share Resource": "مشاركة مصدر",
    "Ask a Question": "اطرح سؤالاً",
    Questions: "الأسئلة",
    Shared: "المشاركات",
    Reply: "رد",
    "Nothing here yet. Be the first to post!":
      "لا شيء هنا بعد. كن أول من ينشر!",
    "Join a course to use the community.": "انضم لمقرر لاستخدام المجتمع.",
    "Write an answer...": "اكتب إجابة...",
    "Needs immediate follow-up": "تحتاج متابعة فورية",
    "Hours per week": "ساعات في الأسبوع",
    "Across selected students": "عبر الطلاب المحددين",
    "No attendance data": "لا توجد بيانات حضور",
    "Assignments, quizzes and exams": "الواجبات والاختبارات والامتحانات",
    "Planned study & assessments": "الدراسة والتقييمات المخططة",
    "Across all courses": "عبر كل المقررات",
    "No courses this term.": "لا توجد مقررات هذا الفصل.",
    "Consider moving or splitting assessments in these weeks.":
      "فكّر في نقل التقييمات أو توزيعها في هذه الأسابيع.",
    "No tasks found. Add one or use Auto-Plan Week.":
      "لا توجد مهام. أضف مهمة أو استخدم التخطيط التلقائي.",
    "All caught up": "لا شيء متأخر",
    "Deadlines and exams": "المواعيد والامتحانات",
    "Needs attention": "يحتاج انتباه",
    "Nothing scheduled": "لا شيء مجدول",
    "No upcoming assessments.": "لا توجد تقييمات قادمة.",
    "No past results found.": "لا توجد نتائج سابقة.",
    "No topic data yet.": "لا توجد بيانات مواضيع بعد.",
    "No learning outcome data yet.": "لا توجد بيانات لمخرجات التعلّم بعد.",
    "Enter a target and press Calculate.": "أدخل هدفاً واضغط احسب.",
    "No grade alerts. Keep it up!": "لا تنبيهات للعلامات. استمر!",
    "No achievements yet. Your first badge is close!":
      "لا إنجازات بعد. شارتك الأولى قريبة!",
    "Earn badges to see your points here.": "اكتسب شارات لترى نقاطك هنا.",
    "All badges earned!": "اكتسبت كل الشارات!",
    "No badges match your filters.": "لا توجد شارات مطابقة.",
    "Tap the bookmark on a resource to save it here.":
      "اضغط على العلامة في أي مصدر لحفظه هنا.",
    "Resources you open will appear here.": "المصادر التي تفتحها ستظهر هنا.",
    "All resources completed": "اكتملت كل المصادر",
    "Great work! Check back when your instructors add new material.":
      "عمل رائع! عُد عندما يضيف مدرّسوك مواد جديدة.",
    "No courses.": "لا توجد مقررات.",
    "No risk factors detected.": "لم تُكتشف عوامل خطر.",
    "No active alerts.": "لا توجد تنبيهات نشطة.",
    "No interventions yet.": "لا توجد تدخلات بعد.",
    Planned: "مخطط",
    "Email check-in": "رسالة متابعة",
    "Advising meeting": "اجتماع إرشادي",
    "Tutoring referral": "تحويل لدروس تقوية",
    "Plan intervention": "تخطيط تدخل",
    "No syllabus topics found.": "لا توجد مواضيع في الخطة.",
    "No CLO data.": "لا توجد بيانات مخرجات.",
    "No content issues detected.": "لم تُكتشف مشكلات في المحتوى.",
    "Taught & assessed": "مُدرَّس ومُقيَّم",
    "Not assessed": "غير مُقيَّم",
    "Not taught": "غير مُدرَّس",
    "No reports found.": "لا توجد تقارير.",
    "No scheduled reports.": "لا توجد تقارير مجدولة.",
    "No accreditation data yet.": "لا توجد بيانات اعتماد بعد.",
    "Every week": "كل أسبوع",
    "Every month": "كل شهر",
    "End of term": "نهاية الفصل",
    Dismissed: "المتجاهلة",
    Restore: "استعادة",
    "Type the course code to confirm": "اكتب رمز المقرر للتأكيد",
    "No posts yet.": "لا منشورات بعد.",
    "Community posts": "منشورات المجتمع",
    "Export Transcript (CSV)": "تصدير كشف العلامات (CSV)",
    "Attendance saved.": "تم حفظ الحضور.",
    "Course quality": "جودة المقرر",
    "Quality %": "الجودة %",
    "No badges yet": "لا شارات بعد",
    "Attendance dropping": "انخفاض الحضور",
    Doc: "مستند",
    "No learning outcomes (CLO1, CLO2...) are mentioned.":
      "لم تُذكر مخرجات تعلّم (CLO1 وCLO2...).",
    "Send reset link": "أرسل رابط الاستعادة",
    "Reset your password": "استعادة كلمة المرور",
    "Enter your email and we will send you a reset link.":
      "أدخل بريدك الإلكتروني وسنرسل لك رابط الاستعادة.",
    "Choose a new password.": "اختر كلمة مرور جديدة.",
    "Save new password": "حفظ كلمة المرور الجديدة",
    "Back to log in": "العودة لتسجيل الدخول",
    "Professor invite code": "رمز دعوة الأستاذ",
    "Your full name": "اسمك الكامل",
    "e.g. Computer Science": "مثال: علوم الحاسوب",
    "e.g. 20231234": "مثال: 20231234",
    "e.g. PROF-2026": "مثال: PROF-2026",
    "At least 10 characters with letters & numbers":
      "10 أحرف على الأقل وتشمل حروفاً وأرقاماً",
    "Repeat your password": "أعد إدخال كلمة المرور",
    "Please enter a valid email address.": "يرجى إدخال بريد إلكتروني صحيح.",
    "Passwords do not match.": "كلمتا المرور غير متطابقتين.",
    "If this email has an account, a reset link is on its way. It is valid for 1 hour.":
      "إذا كان لهذا البريد حساب فسيصلك رابط الاستعادة وهو صالح لمدة ساعة.",
    "Password changed. Taking you to the login page...":
      "تم تغيير كلمة المرور. جارٍ تحويلك لصفحة الدخول...",
    Post: "نشر",
    "Print / Save as PDF": "طباعة / حفظ PDF",
    "Import exam": "استيراد امتحان",
    "Import exam results": "استيراد نتائج امتحان",
    "Results file (CSV)": "ملف النتائج (CSV)",
    "Exam date": "تاريخ الامتحان",
    Midterm: "نصفي",
    Final: "نهائي",
    Import: "استيراد",
    "CLOs covered (for example CLO1,CLO2)": "المخرجات المغطاة (مثال CLO1,CLO2)",
    "Estimated student hours (optional, default by type)":
      "ساعات الطالب المقدّرة (اختياري، الافتراضي حسب النوع)",
    "Import from CSV: two columns, university_id and score":
      "استيراد من CSV: عمودان، university_id وscore",
    "Score out of 100. Leave a field empty if the student is not graded yet.":
      "العلامة من 100. اترك الحقل فارغاً إذا لم يُقيَّم الطالب بعد.",
    "File (PDF, DOC, DOCX, PPT, PPTX, max 20 MB)":
      "الملف (PDF وDOC وDOCX وPPT وPPTX، حتى 20 ميغابايت)",
    "or a link (videos and web pages)": "أو رابط (فيديوهات وصفحات ويب)",
    "Week (optional)": "الأسبوع (اختياري)",
    "Description (optional)": "الوصف (اختياري)",
    "Nothing uploaded yet.": "لم يُرفع شيء بعد.",
    "Join code (from your professor)": "كود الانضمام (من أستاذك)",
    "You joined the course.": "انضممت إلى المقرر.",
    "You left the course.": "انسحبت من المقرر.",
    "Ask a question": "اطرح سؤالاً",
    "Share a resource": "شارك مصدراً",
    "Your question": "سؤالك",
    "Details (optional)": "التفاصيل (اختياري)",
    "Link (optional)": "الرابط (اختياري)",
    "Note (optional if you add a link)": "ملاحظة (اختيارية إذا أضفت رابطاً)",
    "Delete post": "حذف المنشور",
    "CLOs saved.": "تم حفظ المخرجات.",
    "Resource added.": "تمت إضافة المصدر.",
    "Resource deleted.": "تم حذف المصدر.",
    "Post deleted.": "تم حذف المنشور.",
    "Course deleted.": "تم حذف المقرر.",
    "Answer posted.": "تم نشر الإجابة.",
    "Deleted.": "تم الحذف.",
    "Data refreshed.": "تم تحديث البيانات.",
    "Add an assessment first.": "أضف تقييماً أولاً.",
    "No students have joined this course yet.":
      "لم ينضم أي طالب لهذا المقرر بعد.",
    "Exam analyzed. Open Exam Analysis to see it.":
      "تم تحليل الامتحان. افتح «تحليل الامتحانات» لعرضه.",
    "Week (auto-detect)": "الأسبوع (اكتشاف تلقائي)",
    "Term start date (first day of week 1)":
      "تاريخ بداية الفصل (أول يوم في الأسبوع 1)",
    'Add a "bloom" or "text" row to the CSV to see this chart.':
      'أضف صف "bloom" أو "text" في ملف CSV لعرض هذا المخطط.',
    "Optional rows (first cell is the row name):":
      "صفوف اختيارية (الخلية الأولى هي اسم الصف):",
    "(question wording),": "(نص السؤال)،",
    "(Remember...Create),": "(Remember...Create)،",
    "(average seconds).": "(متوسط الثواني).",
  };

  var NOUNS = {
    document: "مستند",
    documents: "مستند",
    question: "سؤال",
    questions: "سؤال",
    section: "قسم",
    sections: "قسم",
    report: "تقرير",
    reports: "تقرير",
    student: "طالب",
    students: "طالب",
    course: "مقرر",
    courses: "مقرر",
    "active courses": "مقرر نشط",
    task: "مهمة",
    tasks: "مهمة",
    badge: "شارة",
    badges: "شارة",
    resource: "مصدر",
    resources: "مصدر",
    "open recommendations": "توصية مفتوحة",
    results: "نتيجة",
    slides: "شريحة",
    slide: "شريحة",
    posts: "منشور",
    "open actions": "إجراء مفتوح",
    applied: "مطبّق",
    ready: "جاهز",
    scheduled: "مجدول",
    "pending analysis": "بانتظار التحليل",
    "credit hours": "ساعة معتمدة",
    upcoming: "قادم",
    completed: "مكتمل",
    saved: "محفوظ",
    days: "يوم",
    day: "يوم",
    weeks: "أسبوع",
    pts: "نقطة",
    items: "عنصر",
  };

  var PATTERNS = [
    [
      /^Week (\d+) congestion$/,
      function (m) {
        return "ازدحام في الأسبوع " + m[1];
      },
    ],
    [
      /^Week (\d+) workload spike$/,
      function (m) {
        return "ارتفاع حاد في العبء بالأسبوع " + m[1];
      },
    ],
    [
      /^Average workload reaches (\d+)\/100 in week (\d+)\.$/,
      function (m) {
        return "يصل متوسط العبء إلى " + m[1] + "/100 في الأسبوع " + m[2] + ".";
      },
    ],
    [
      /^Average student workload reaches (\d+)\/100\.$/,
      function (m) {
        return "يصل متوسط عبء الطالب إلى " + m[1] + "/100.";
      },
    ],
    [
      /^(CLO\d+) under-assessed$/,
      function (m) {
        return m[1] + " غير مُقيَّم بما يكفي";
      },
    ],
    [
      /^(CLO\d+) is only (\d+)% covered in (.+)\.$/,
      function (m) {
        return m[1] + " مُغطّى بنسبة " + m[2] + "% فقط في " + m[3] + ".";
      },
    ],
    [
      /^(\d+) students? (?:has|have) attendance below 65%\.$/,
      function (m) {
        return m[1] + " طالب حضورهم أقل من 65%.";
      },
    ],
    [
      /^Overload in weeks? (.+)$/,
      function (m) {
        return "ضغط زائد في الأسبوع " + m[1];
      },
    ],
    [
      /^Very dense: about (\d+) words per page \(aim for under (\d+)\)\.$/,
      function (m) {
        return (
          "كثيف جداً: نحو " +
          m[1] +
          " كلمة في الصفحة (الهدف أقل من " +
          m[2] +
          ")."
        );
      },
    ],
    [
      /^(\d+) slides? (?:has|have) more than 150 words\.$/,
      function (m) {
        return m[1] + " شريحة فيها أكثر من 150 كلمة.";
      },
    ],
    [
      /^The document is very short \((\d+) words\)\.$/,
      function (m) {
        return "المستند قصير جداً (" + m[1] + " كلمة).";
      },
    ],
    [
      /^Join code: (.+)$/,
      function (m) {
        return "كود الانضمام: " + m[1];
      },
    ],
    [
      /^Showing (\d+) of (\d+) (.+)$/,
      function (m) {
        return "عرض " + m[1] + " من " + m[2] + " " + (NOUNS[m[3]] || m[3]);
      },
    ],
    [
      /^In (\d+) days?$/,
      function (m) {
        return "بعد " + m[1] + " يوم";
      },
    ],
    [
      /^(\d+)d overdue$/,
      function (m) {
        return "متأخر " + m[1] + " يوم";
      },
    ],
    [
      /^(\d+) (.+)$/,
      function (m) {
        return NOUNS[m[2]] ? m[1] + " " + NOUNS[m[2]] : null;
      },
    ],
    [
      /^Week (\d+)$/,
      function (m) {
        return "الأسبوع " + m[1];
      },
    ],
    [
      /^Level (\d+)$/,
      function (m) {
        return "المستوى " + m[1];
      },
    ],
    [
      /^Welcome back, (.+)$/,
      function (m) {
        return "أهلاً بعودتك، " + m[1];
      },
    ],
    [
      /^Welcome, (.+)$/,
      function (m) {
        return "مرحباً، " + m[1];
      },
    ],
    [
      /^Next: (.+)$/,
      function (m) {
        return "التالي: " + m[1];
      },
    ],
    [
      /^(\d+)% complete$/,
      function (m) {
        return "اكتمل " + m[1] + "%";
      },
    ],
    [
      /^(High|Medium|Low) priority$/,
      function (m) {
        return (
          "أولوية " + { High: "عالية", Medium: "متوسطة", Low: "منخفضة" }[m[1]]
        );
      },
    ],
    [
      /^(High|Medium|Low) risk$/,
      function (m) {
        return "خطر " + { High: "عالٍ", Medium: "متوسط", Low: "منخفض" }[m[1]];
      },
    ],
    [
      /^(Low|Medium|High) effort$/,
      function (m) {
        return "جهد " + { High: "عالٍ", Medium: "متوسط", Low: "منخفض" }[m[1]];
      },
    ],
    [
      /^Demo mode: server not reachable\.$/,
      function () {
        return "وضع تجريبي: تعذّر الوصول للخادم.";
      },
    ],
    [
      /^Could not load data from the server\. Please check your connection and try again\.$/,
      function () {
        return "تعذّر تحميل البيانات من الخادم. تحقق من الاتصال وحاول مجدداً.";
      },
    ],
    [
      /^Grades saved\.$/,
      function () {
        return "تم حفظ العلامات.";
      },
    ],
    [
      /^Attendance saved\.$/,
      function () {
        return "تم حفظ الحضور.";
      },
    ],
    [
      /^Assessment added\.$/,
      function () {
        return "تمت إضافة التقييم.";
      },
    ],
    [
      /^Posted\.$/,
      function () {
        return "تم النشر.";
      },
    ],
    [
      /^Sent to (\d+) students?\.$/,
      function (m) {
        return "أُرسل إلى " + m[1] + " طالب.";
      },
    ],
    [
      /^(\d+) students? notified\.$/,
      function (m) {
        return "تم إشعار " + m[1] + " طالب.";
      },
    ],
    [
      /^Notification sent to (.+)\.$/,
      function (m) {
        return "تم إرسال الإشعار إلى " + m[1] + ".";
      },
    ],
    [
      /^(.+) was already notified\.$/,
      function (m) {
        return "تم إشعار " + m[1] + " مسبقاً.";
      },
    ],
    [
      /^Tick the students who attended\. Lectures recorded so far: (\d+)$/,
      function (m) {
        return "حدّد الطلاب الحاضرين. المحاضرات المسجّلة حتى الآن: " + m[1];
      },
    ],
  ];

  var ATTRS = ["placeholder", "title", "aria-label"];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1 };
  var textOrig = new WeakMap();
  var attrOrig = new WeakMap();
  var missing = {};
  var debug = /[?&]i18ndebug=1/.test(window.location.search);
  var lang = "en";

  function fixArabicDirection() {
    if (lang !== "ar") return;

    document.documentElement.setAttribute("dir", "rtl");
    document.documentElement.setAttribute("lang", "ar");
    document.body.setAttribute("dir", "rtl");
  }

  var AI_KEY = "qa-ai-i18n";
  var aiCache = {};
  var aiPending = {};
  var aiAsked = {};
  var aiTimer = null;
  try {
    aiCache = JSON.parse(localStorage.getItem(AI_KEY) || "{}") || {};
  } catch (e) {}

  function aiSave() {
    try {
      localStorage.setItem(AI_KEY, JSON.stringify(aiCache));
    } catch (e) {}
  }

  function toTemplate(text) {
    var nums = [];
    var tpl = text.replace(/\d+(?:\.\d+)?/g, function (m) {
      nums.push(m);
      return "{" + (nums.length - 1) + "}";
    });
    return { tpl: tpl, nums: nums };
  }

  function fillTemplate(tpl, nums) {
    return tpl.replace(/\{(\d+)\}/g, function (_, i) {
      return nums[i] != null ? nums[i] : "";
    });
  }

  function aiLookup(key) {
    var t = toTemplate(key);
    var hit = aiCache[t.tpl];
    return hit ? fillTemplate(hit, t.nums) : null;
  }

  function aiQueue(key) {
    var tpl = toTemplate(key).tpl;
    if (aiCache[tpl] || aiAsked[tpl]) return;
    aiAsked[tpl] = 1;
    aiPending[tpl] = 1;
    clearTimeout(aiTimer);
    aiTimer = setTimeout(aiFlush, 800);
  }

  function aiFlush() {
    var list = Object.keys(aiPending).slice(0, 40);
    if (!list.length || !window.api) return;
    list.forEach(function (k) {
      delete aiPending[k];
    });

    window.api
      .post("/api/i18n/translate", { strings: list }, { auth: false })
      .then(function (res) {
        Object.assign(aiCache, (res && res.translations) || {});
        aiSave();
        if (lang === "ar") setLang("ar");
        if (Object.keys(aiPending).length) aiFlush();
      })
      .catch(function () {});
  }

  function aiLoadDictionary() {
    if (!window.api) return Promise.resolve();
    return window.api
      .get("/api/i18n/dictionary", null, { auth: false })
      .then(function (res) {
        Object.assign(aiCache, (res && res.translations) || {});
        aiSave();
      })
      .catch(function () {});
  }

  function tr(text) {
    var key = String(text).trim();
    if (!key) return null;
    if (Object.prototype.hasOwnProperty.call(DICT, key)) return DICT[key];
    if (key.indexOf(" · ") > 0) {
      var changed = false;
      var out = key.split(" · ").map(function (p) {
        var r = tr(p);
        if (r !== null) {
          changed = true;
          return r;
        }
        return p;
      });
      return changed ? out.join(" · ") : null;
    }
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = key.match(PATTERNS[i][0]);
      if (m) {
        var r2 = PATTERNS[i][1](m);
        if (r2 !== null) return r2;
      }
    }

    if (lang === "ar" && /[A-Za-z]{3,}/.test(key) && key.length <= 200) {
      var ai = aiLookup(key);
      if (ai !== null) return ai;
      aiQueue(key);
    }
    if (debug && /[A-Za-z]{3,}/.test(key)) missing[key] = 1;
    return null;
  }

  function textNode(node, toArabic) {
    if (!toArabic) {
      if (textOrig.has(node)) {
        node.nodeValue = textOrig.get(node);
        textOrig.delete(node);
      }
      return;
    }
    var res = tr(node.nodeValue);
    if (res === null) return;
    var v = node.nodeValue;
    if (!textOrig.has(node)) textOrig.set(node, v);
    node.nodeValue = v.match(/^\s*/)[0] + res + v.match(/\s*$/)[0];
  }

  function attrs(el, toArabic) {
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute(a)) return;
      var saved = attrOrig.get(el) || {};
      if (!toArabic) {
        if (saved[a] != null) {
          el.setAttribute(a, saved[a]);
          delete saved[a];
        }
        return;
      }
      var res = tr(el.getAttribute(a));
      if (res === null) return;
      if (saved[a] == null) saved[a] = el.getAttribute(a);
      attrOrig.set(el, saved);
      el.setAttribute(a, res);
    });
  }

  function walk(node, toArabic) {
    if (node.nodeType === 1 && node.hasAttribute("data-user")) return;
    if (node.nodeType === 3) return textNode(node, toArabic);
    if (node.nodeType !== 1) return;
    if (node.hasAttribute("data-user")) return;
    if (
      SKIP[node.tagName] ||
      node.classList.contains("material-symbols-outlined")
    )
      return;
    attrs(node, toArabic);
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c, toArabic);
  }
  var observer = new MutationObserver(function (list) {
    if (lang !== "ar") return;
    observer.disconnect();
    list.forEach(function (m) {
      if (m.type === "childList")
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          walk(n, true);
        });
      else if (m.type === "characterData") walk(m.target, true);
    });
    observe();
  });

  function observe() {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function setLang(next) {
    lang = next === "ar" ? "ar" : "en";

    observer.disconnect();

    if (lang === "ar") {
      fixArabicDirection();
    } else {
      document.documentElement.setAttribute("dir", "ltr");
      document.documentElement.setAttribute("lang", "en");
      document.body.setAttribute("dir", "ltr");
    }

    walk(document.body, lang === "ar");

    if (lang === "ar") observe();
  }

  function saved() {
    try {
      return localStorage.getItem("qa-lang") === "ar" ? "ar" : "en";
    } catch (e) {
      return "en";
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    setLang(saved());
    aiLoadDictionary().then(function () {
      if (lang === "ar") setLang("ar");
    });
    if (debug)
      setTimeout(function () {
        console.log(
          "Untranslated:",
          JSON.stringify(Object.keys(missing), null, 1),
        );
      }, 3000);
  });
  window.addEventListener("qa:prefs", function (e) {
    setLang(e && e.detail && e.detail.lang ? e.detail.lang : saved());
  });
  window.addEventListener("storage", function (e) {
    if (e.key === "qa-lang") setLang(saved());
  });
  window.i18nMissing = function () {
    return Object.keys(missing);
  };
})();
