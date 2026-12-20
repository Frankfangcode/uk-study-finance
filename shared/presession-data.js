// 2027 年語言班報價，英鎊。未列出的欄位待確認。
(function (root) {
  const catalog = {
    glasgow: {
      url: "https://www.gla.ac.uk/schools/mlc/eas/pre-sessionalenglishcourses/in-person/in-personkeydatesfees/",
      courses: [
        {
          weeks: 18,
          fee: 10300,
        },
        {
          weeks: 14,
          fee: 8010,
        },
        {
          weeks: 10,
          fee: 5720,
        },
        {
          weeks: 5,
          fee: 2860,
        },
      ],
    },
    edinburgh: {
      url: "https://ele.ed.ac.uk/pre-sessional-english/summer-eap-courses",
      courses: [
        {
          weeks: 10,
          fee: 6999,
        },
        {
          weeks: 6,
          fee: 4260,
        },
      ],
    },
    manchester: {
      url: "https://www.ucae.manchester.ac.uk/study/pre-sessional-courses/dates-and-fees/index.htm",
      courses: [
        {
          weeks: 10,
          fee: 6050,
        },
        {
          weeks: 6,
          fee: 3630,
        },
        {
          weeks: 4,
          fee: 2420,
        },
        {
          weeks: 2,
          fee: 1210,
        },
        {
          weeks: 10,
          fee: 6050,
          online: true,
        },
        {
          weeks: 6,
          fee: 3630,
          online: true,
        },
      ],
    },
    leeds: {
      url: "https://courses.leeds.ac.uk/k023/",
      courses: [
        {
          weeks: 10,
          fee: 6078,
        },
      ],
      note: "限商用英語 Language for Business。",
    },
    sheffield: {
      url: "https://sheffield.ac.uk/eltc/our-courses/pre-sessional-courses/summer",
      courses: [
        {
          weeks: 10,
          fee: 5500,
        },
        {
          weeks: 6,
          fee: 3300,
        },
      ],
    },
    southampton: {
      url: "https://www.southampton.ac.uk/study/pre-sessional",
      courses: [
        {
          weeks: 14,
          fee: 8120,
          deposit: 500,
        },
        {
          weeks: 10,
          fee: 5800,
          deposit: 500,
        },
        {
          weeks: 6,
          fee: 3480,
          deposit: 500,
        },
      ],
    },
    bristol: {
      url: "https://www.bristol.ac.uk/academic-language/study/pre-sessional/fees/",
      courses: [
        {
          weeks: 10,
          fee: 6140,
          deposit: 6140,
        },
        {
          weeks: 6,
          fee: 3750,
          deposit: 3750,
        },
      ],
    },
    warwick: {
      url: "https://warwick.ac.uk/study/short-courses/pre-sessional-english/courses/10-week-presessional-english/",
      courses: [
        {
          weeks: 10,
          fee: 6250,
        },
        {
          weeks: 6,
          fee: 3750,
          url: "https://warwick.ac.uk/study/short-courses/pre-sessional-english/courses/6-week-presessional-english/",
        },
      ],
    },
    birmingham: {
      url: "https://www.birmingham.ac.uk/study/undergraduate/subjects/pre-sessional-english-courses/english-for-academic-purposes",
      courses: [
        {
          weeks: 20,
          fee: 11800,
        },
        {
          weeks: 15,
          fee: 8850,
        },
        {
          weeks: 10,
          fee: 5900,
        },
        {
          weeks: 6,
          fee: 3540,
        },
        {
          weeks: 4,
          fee: 2360,
        },
      ],
    },
    nottingham: {
      url: "https://www.nottingham.ac.uk/cele/pre-sessional/dates-and-fees.aspx",
      courses: [
        {
          weeks: 20,
          fee: 11000,
        },
        {
          weeks: 10,
          fee: 5500,
        },
        {
          weeks: 6,
          fee: 3300,
        },
      ],
    },
    durham: {
      url: "https://www.durham.ac.uk/departments/centres/academic-development/study/presessional/your-courses/course-dates-and-application-process/",
      courses: [
        {
          weeks: 20,
          fee: 12000,
        },
        {
          weeks: 10,
          fee: 6000,
        },
        {
          weeks: 10,
          fee: 6000,
          online: true,
        },
        {
          weeks: 6,
          fee: 3600,
          online: true,
        },
      ],
    },
    exeter: {
      url: "https://www.exeter.ac.uk/study/international-study-centre/pre-sessional-english/",
      courses: [],
    },
    york: {
      url: "https://www.york.ac.uk/study/international/applying/international-pathway-college/pre-sessionals/online/",
      courses: [
        {
          weeks: 10,
          fee: 5782,
          online: true,
        },
        {
          weeks: 6,
          fee: 3535,
          online: true,
        },
        {
          weeks: 4,
          fee: 2323,
          online: true,
        },
      ],
    },
    bath: {
      url: "https://www.bath.ac.uk/guides/choosing-your-pre-sessional-course/",
      courses: [
        {
          weeks: 10,
          fee: 3500,
          online: true,
        },
        {
          weeks: 6,
          fee: 2100,
          online: true,
        },
      ],
      note: "僅列春季線上課程，暑期實體費用待確認。",
    },
    lancaster: {
      url: "https://www.lancaster.ac.uk/study/entry-requirements/pre-sessional-english/short-course/index.php",
      courses: [
        {
          weeks: 4,
          fee: 2950,
        },
        {
          weeks: 5,
          fee: 2950,
          online: true,
        },
      ],
      note: "校方單人套房每週 £206.08，另須準備生活費。",
    },
    kcl: {
      url: "https://www.kcl.ac.uk/study/international/pre-sessional/courses/11-week-face-to-face-pre-sessional",
      courses: [
        {
          weeks: 11,
          fee: 9700,
        },
      ],
    },
    liverpool: {
      url: "https://www.liverpool.ac.uk/study/english-language-centre/pre-sessional-english-courses-for-applicants/dates-and-fees/",
      courses: [
        {
          weeks: 6,
          fee: 3654,
        },
        {
          weeks: 10,
          fee: 5750,
        },
      ],
    },
    "st-andrews": {
      url: "https://www.st-andrews.ac.uk/lifelong-learning/courses/pre-sessional/",
      courses: [],
    },
    ucl: {
      url: "https://www.ucl.ac.uk/study/clie/pre-sessional/pre-sessional-english-postgraduates",
      courses: [
        {
          weeks: 11,
          fee: 8575,
          online: true,
          application: 90,
        },
        {
          weeks: 8,
          fee: 7950,
          application: 90,
        },
      ],
    },
    newcastle: {
      url: "https://www.ncl.ac.uk/international/language/",
      courses: [],
    },
  };
  if (typeof module === "object" && module.exports) module.exports = catalog;
  else root.PresessionData = catalog;
})(globalThis);
