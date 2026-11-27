/* Smart QA - public/js/pages/home.js
   Landing page (index.html): theme, language (EN/AR + RTL), mobile menu,
   animated stats, footer year and smooth anchor scrolling. */
(function () {
  "use strict";

  var THEME_KEY = "qa-theme";
  var LANG_KEY = "qa-lang";

  var I18N = {
    en: {
      navFeatures: "Features",
      navHow: "How it works",
      navRoles: "Who it's for",
      login: "Log in",
      register: "Get Started",
      badge: "ABET-ready academic governance",
      heroTitle:
        "Course quality you can measure. Workload students can manage.",
      heroSub:
        "Smart QA analyzes syllabi, lectures, exams and assignments to spot overload, weak outcomes and at-risk students early — before the semester is lost.",
      ctaStart: "Create free account",
      ctaHow: "See how it works",
      stat1: "Weeks of workload modelled",
      stat2: "Learning outcomes tracked",
      stat3: "Analysis & planning tools",
      stat4: "Roles: professor & student",
      featTitle: "Everything a quality audit needs",
      featSub:
        "From the first slide to the final grade, Smart QA connects what is taught, what is assessed and what students experience.",
      f1t: "Workload heatmap",
      f1d: "See assignment and exam clusters across 16 weeks and catch overload before it happens.",
      f2t: "CLO alignment audit",
      f2d: "Check that every learning outcome is directly assessed and see which ones are under-covered.",
      f3t: "Exam quality analysis",
      f3d: "Difficulty, discrimination and distractor analysis for every question you write.",
      f4t: "Lecture content analyzer",
      f4d: "Compare planned syllabus topics with what your slides really cover.",
      f5t: "Early warning system",
      f5d: "Identify at-risk students from workload, attendance and grade trends, and track interventions.",
      f6t: "Smart recommendations",
      f6d: "One-click rebalancing suggestions with a projected impact before you apply them.",
      howTitle: "How it works",
      s1t: "Upload your course material",
      s1d: "Add the syllabus, lectures, exams and assignments for a course.",
      s2t: "Run the audit",
      s2d: "Smart QA scores workload, alignment and assessment quality automatically.",
      s3t: "Act on the results",
      s3d: "Apply recommendations, export reports and follow students who need support.",
      rolesTitle: "Built for both sides of the classroom",
      profTitle: "For professors",
      p1: "Quality dashboard for every course and term",
      p2: "Exam, lecture and CLO analysis in one place",
      p3: "Accreditation-ready PDF reports",
      profCta: "Join as professor",
      stuTitle: "For students",
      st1: "See your real workload across all courses",
      st2: "Plan study sessions and track deadlines",
      st3: "Follow your grades and earn achievements",
      stuCta: "Join as student",
      ctaTitle: "Ready to audit your first course?",
      ctaSub: "Create an account in under a minute.",
      ctaStart2: "Get started",
      footSub: "Academic Governance",
    },

    ar: {
      navFeatures: "المميزات",
      navHow: "كيف يعمل",
      navRoles: "لمن هذه المنصة",
      login: "تسجيل الدخول",
      register: "ابدأ الآن",
      badge: "حوكمة أكاديمية جاهزة لمعايير ABET",
      heroTitle: "جودة مقررات يمكن قياسها. وعبء دراسي يستطيع الطلاب إدارته.",
      heroSub:
        "تحلل Smart QA الخطط الدراسية والمحاضرات والامتحانات والواجبات لاكتشاف الضغط الزائد وضعف المخرجات والطلاب المعرّضين للخطر مبكراً — قبل ضياع الفصل.",
      ctaStart: "أنشئ حساباً مجانياً",
      ctaHow: "شاهد كيف يعمل",
      stat1: "أسبوعاً من نمذجة العبء الدراسي",
      stat2: "مخرجات تعلّم متتبَّعة",
      stat3: "أداة تحليل وتخطيط",
      stat4: "الأدوار: أستاذ وطالب",
      featTitle: "كل ما يحتاجه تدقيق الجودة",
      featSub:
        "من الشريحة الأولى حتى الدرجة النهائية، تربط Smart QA بين ما يُدرَّس وما يُقيَّم وما يعيشه الطلاب.",
      f1t: "خريطة حرارية للعبء الدراسي",
      f1d: "شاهد تجمّع الواجبات والامتحانات على مدى 16 أسبوعاً واكتشف الضغط قبل حدوثه.",
      f2t: "تدقيق مواءمة مخرجات التعلّم",
      f2d: "تأكد من تقييم كل مخرج تعلّم مباشرة واعرف المخرجات الأقل تغطية.",
      f3t: "تحليل جودة الامتحانات",
      f3d: "تحليل الصعوبة والتمييز والمشتتات لكل سؤال تكتبه.",
      f4t: "محلل محتوى المحاضرات",
      f4d: "قارن مواضيع الخطة الدراسية مع ما تغطيه شرائحك فعلاً.",
      f5t: "نظام الإنذار المبكر",
      f5d: "حدد الطلاب المعرّضين للخطر من اتجاهات العبء والحضور والدرجات، وتابع التدخلات.",
      f6t: "توصيات ذكية",
      f6d: "اقتراحات لإعادة التوازن بضغطة واحدة مع الأثر المتوقع قبل التطبيق.",
      howTitle: "كيف يعمل",
      s1t: "ارفع مواد المقرر",
      s1d: "أضف الخطة الدراسية والمحاضرات والامتحانات والواجبات للمقرر.",
      s2t: "شغّل التدقيق",
      s2d: "تقيّم Smart QA العبء والمواءمة وجودة التقييم تلقائياً.",
      s3t: "تصرّف بناءً على النتائج",
      s3d: "طبّق التوصيات وصدّر التقارير وتابع الطلاب الذين يحتاجون دعماً.",
      rolesTitle: "مصممة للطرفين داخل الصف",
      profTitle: "للأساتذة",
      p1: "لوحة جودة لكل مقرر وفصل دراسي",
      p2: "تحليل الامتحانات والمحاضرات والمخرجات في مكان واحد",
      p3: "تقارير PDF جاهزة للاعتماد الأكاديمي",
      profCta: "انضم كأستاذ",
      stuTitle: "للطلاب",
      st1: "اطّلع على عبئك الحقيقي عبر جميع المقررات",
      st2: "خطّط لجلسات الدراسة وتابع المواعيد",
      st3: "تابع درجاتك واكسب الإنجازات",
      stuCta: "انضم كطالب",
      ctaTitle: "هل أنت مستعد لتدقيق أول مقرر لديك؟",
      ctaSub: "أنشئ حساباً في أقل من دقيقة.",
      ctaStart2: "ابدأ الآن",
      footSub: "الحوكمة الأكاديمية",
    },
  };

  function $(id) {
    return document.getElementById(id);
  }

  var read = window.qaStore.read;
  var write = window.qaStore.write;
  var remove = window.qaStore.remove;

  function applyTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    var ic = $("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
  }

  function initTheme() {
    applyTheme(read(THEME_KEY) === "dark" ? "dark" : "light");
    var btn = $("theme");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = document.documentElement.classList.contains("dark")
        ? "light"
        : "dark";
      write(THEME_KEY, next);
      applyTheme(next);
    });
  }

  var currentLang = "en";

  function applyLang(lang) {
    currentLang = I18N[lang] ? lang : "en";
    var dict = I18N[currentLang];

    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (dict[key] !== undefined) nodes[i].textContent = dict[key];
    }

    var langTxt = $("langTxt");
    if (langTxt)
      langTxt.textContent =
        currentLang === "ar" ? "English / LTR" : "العربية / RTL";

    document.title =
      currentLang === "ar"
        ? "Smart QA — منصة الحوكمة الأكاديمية"
        : "Smart QA — Academic Governance Platform";
  }

  function initLang() {
    var saved = read(LANG_KEY);
    applyLang(saved === "ar" ? "ar" : "en");

    var btn = $("lang");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = currentLang === "ar" ? "en" : "ar";
      write(LANG_KEY, next);
      applyLang(next);
    });
  }

  function initMenu() {
    var btn = $("menuBtn");
    var menu = $("mobileMenu");
    if (!btn || !menu) return;

    btn.addEventListener("click", function () {
      menu.classList.toggle("hidden");
    });

    var links = menu.querySelectorAll("a");
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener("click", function () {
        menu.classList.add("hidden");
      });
    }
  }

  function animateCount(el) {
    var target = parseInt(el.getAttribute("data-count"), 10);
    if (isNaN(target)) return;

    var duration = 1200;
    var start = null;

    function step(ts) {
      if (start === null) start = ts;
      var progress = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(target * eased));
      if (progress < 1) requestAnimationFrame(step);
    }
    el.textContent = "0";
    requestAnimationFrame(step);
  }

  function initStats() {
    var counters = document.querySelectorAll("[data-count]");
    if (!counters.length) return;

    var reduce =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) return;

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            animateCount(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.4 },
    );

    counters.forEach(function (el) {
      observer.observe(el);
    });
  }

  function initYear() {
    var y = $("year");
    if (y) y.textContent = new Date().getFullYear();
  }

  function initAnchors() {
    var links = document.querySelectorAll('a[href^="#"]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener("click", function (e) {
        var id = this.getAttribute("href");
        if (!id || id === "#") return;
        var target = document.querySelector(id);
        if (!target) return;
        e.preventDefault();
        var top = target.getBoundingClientRect().top + window.pageYOffset - 64;
        window.scrollTo({ top: top, behavior: "smooth" });
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initLang();
    initMenu();
    initStats();
    initYear();
    initAnchors();
  });
})();
