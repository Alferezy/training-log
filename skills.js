"use strict";

const appStartedAt = performance.now();
const skillGrid = document.querySelector("#skill-grid");
const searchInput = document.querySelector("#skill-search");
const tierButtons = [...document.querySelectorAll(".tier-filter")];
const muscleGroupFilter = document.querySelector("#skill-muscle-filter");
const resultsCount = document.querySelector("#results-count");
const noResults = document.querySelector("#no-results");
const skillDialog = document.querySelector("#skill-dialog");
const skillDialogClose = document.querySelector("#skill-dialog-close");
const skillDialogTitle = document.querySelector("#skill-dialog-title");
const skillDialogTier = document.querySelector("#skill-dialog-tier");
const skillDialogFocus = document.querySelector("#skill-dialog-focus");
const skillDialogFocusNote = document.querySelector("#skill-dialog-focus-note");
const skillDialogMuscles = document.querySelector("#skill-dialog-muscles");
const skillBodyMap = document.querySelector("#skill-body-map");
const skillDialogRelated = document.querySelector("#skill-dialog-related");
const skillDialogRelatedEmpty = document.querySelector("#skill-dialog-related-empty");
const skillDialogProgressions = document.querySelector("#skill-dialog-progressions");
const skillDialogPrerequisites = document.querySelector("#skill-dialog-prerequisites");
const skillDialogPrerequisiteCount = document.querySelector("#skill-dialog-prerequisite-count");
const skillProgressOverview = document.querySelector("#skill-progress-overview");
const skillProgressStorageError = document.querySelector("#skill-progress-storage-error");
const skillProgressJourney = document.querySelector("#skill-progress-journey");
const skillProgressCanDo = document.querySelector("#skill-progress-can-do");
const skillProgressAchievedOn = document.querySelector("#skill-progress-achieved-on");
const skillProgressPrerequisiteCount = document.querySelector("#skill-progress-prerequisite-count");
const skillProgressBest = document.querySelector("#skill-progress-best");
const skillProgressStatus = document.querySelector("#skill-progress-status");
const skillProgressForm = document.querySelector("#skill-progress-form");
const skillProgressHistory = document.querySelector("#skill-progress-history");
const skillProgressHistoryEmpty = document.querySelector("#skill-progress-history-empty");
const skillProgressStorageKey = "training-log-skill-progress-v1";
const tierOrder = ["D", "C", "B", "A", "S"];
const basqueMonths = [
  "urtarrilaren", "otsailaren", "martxoaren", "apirilaren",
  "maiatzaren", "ekainaren", "uztailaren", "abuztuaren",
  "irailaren", "urriaren", "azaroaren", "abenduaren",
];
const flexibilityFocusSkills = new Set(["v_sit", "straddle_lsit"]);
const balancedFocusSkills = new Set([
  "press_to_handstand",
  "l_sit_floor",
  "freestanding_handstand",
  "wall_handstand",
  "frogstand_crow",
  "pistol_squat",
  "jump_360",
]);
const focusDetails = {
  strength: {
    label: "Indarra lantzeko",
    note: "Indar handia eta jarrerari eusteko kontrola behar dira. Mugikortasun ona ere lagungarria da ariketa segurtasunez egiteko.",
  },
  flexibility: {
    label: "Malgutasuna lantzeko",
    note: "Malgutasuna eta mugimendu-anplitudea lantzen dira, baita tarte horretan indarra eta kontrola izatea ere.",
  },
  balanced: {
    label: "Lanketa orekatua",
    note: "Indarra, mugikortasuna eta mugimenduaren kontrola batera lantzen dira.",
  },
};
const muscleRegionRules = [
  { pattern: /\b(?:deltoideak|sorbaldak|sorbalda[- ](?:egonkortzaileak|depresoreak|hedatzaileak))\b/i, regions: ["shoulders"] },
  { pattern: /\btrapezioak\b/i, regions: ["shoulders", "upper-back"] },
  { pattern: /\b(?:pektoralak|bularra)\b/i, regions: ["chest"] },
  { pattern: /\bzerratu(?:a)?\b/i, regions: ["serratus"] },
  { pattern: /\b(?:bizeps(?:aren tendoia)?|brakiala)\b/i, regions: ["biceps"] },
  { pattern: /\btrizepsa\b/i, regions: ["triceps"] },
  { pattern: /\b(?:besaurreak|eskumuturr(?:ak|a)|eskumuturraren flexoreak|heldulekua)\b/i, regions: ["forearms"] },
  { pattern: /\b(?:dortsalak|biribil handia)\b/i, regions: ["lats"] },
  { pattern: /\b(?:abdominalak|gorputz-enborra|konpresioa)\b/i, regions: ["core"] },
  { pattern: /\b(?:zeiharrak|gerri karratua)\b/i, regions: ["obliques", "lower-back"] },
  { pattern: /\bbizkarraldea\b/i, regions: ["lower-back"] },
  { pattern: /\bgluteoak\b/i, regions: ["glutes"] },
  { pattern: /\baldaka-flexoreak\b/i, regions: ["hip-flexors"] },
  { pattern: /\bkuadrizepsa\b/i, regions: ["quads"] },
  { pattern: /\badduktoreak\b/i, regions: ["adductors"] },
  { pattern: /\btxahalak\b/i, regions: ["calves"] },
];
const muscleGroupRules = [
  { id: "chest", label: "BULAR", regions: ["chest"] },
  { id: "back", label: "BIZKARRA", regions: ["upper-back", "lats", "lower-back"] },
  { id: "arms", label: "BESOAK", regions: ["biceps", "triceps", "forearms"] },
  { id: "shoulders", label: "SORBALDAK", regions: ["shoulders", "serratus"] },
  { id: "core", label: "SABELA", regions: ["core", "obliques"] },
  { id: "hips", label: "ALDAKAK ETA IPURMASAILAK", regions: ["hip-flexors", "glutes"] },
  { id: "legs", label: "HANKAK", regions: ["quads", "adductors", "hamstrings", "calves"] },
];
function getMuscleGroups(muscles) {
  const activeRegions = new Set();
  for (const muscle of muscles) {
    for (const rule of muscleRegionRules) {
      if (rule.pattern.test(muscle)) rule.regions.forEach((region) => activeRegions.add(region));
    }
  }
  return muscleGroupRules.filter((group) => group.regions.some((region) => activeRegions.has(region)));
}
const skillNameAliases = {
  freestanding_hspu: ["freestanding hspu"],
  hspu_wall: ["wall hspu"],
  human_flag: ["full flag"],
  tucked_human_flag: ["tuck flag", "tucked flag"],
  back_lever_tuck: ["tuck back lever"],
  frogstand_crow: ["frogstand", "crow pose"],
  one_arm_chinup_negatives: ["one arm negatives", "one arm chin up negatives"],
  l_sit_floor: ["l sit on the floor", "l sit on parallettes"],
  adv_tuck_front_lever: ["advanced tuck fl"],
};
const userPhoto = (attachment, alt) => ({
  src: `./images/skills/user/attachment-${String(attachment).padStart(2, "0")}.jpg`,
  alt,
});
const skillPhotos = {
  victorian: userPhoto(1, "Kirolaria, barra paraleloetan horizontalean Victorian eutsiz."),
  one_arm_planche: userPhoto(2, "Kirolaria, beso bakarreko plancheari eutsiz."),
  one_arm_hspu: userPhoto(3, "Kirolaria, beso bakarreko eskuko zutikakoari eutsiz."),
  maltese: userPhoto(4, "Kirolaria, barren arteko Maltese euskarria horizontalean eutsiz."),
  "90_degree_hold": userPhoto(6, "Kirolaria, besoak tolestuta dituen plancheari lurretik gertu eutsiz."),
  "90_degree_pushup": userPhoto(5, "Kirolaria, besoak tolestuta 90°-ko flexioa egiten."),
  planche_pushup: userPhoto(7, "Kirolaria, plancheari eutsiz barra paraleloetan."),
  one_arm_pullup: userPhoto(8, "Kirolaria, barra batean beso bakarreko dominada egiten."),
  straddle_planche: userPhoto(13, "Kirolaria, hankak zabalik plancheari eutsiz barra paraleloetan."),
  freestanding_hspu: userPhoto(10, "Kirolaria, barra paraleloetan eskuko zutikako flexio batean jaisten."),
  iron_cross: userPhoto(11, "Kirolaria, eraztunetan sostengu gurutzatuaren progresioa lantzen."),
  v_sit: userPhoto(12, "Kirolaria, V-sitari eutsiz barra paraleloetan."),
  full_planche: userPhoto(9, "Kirolaria, planche osoari lurrean eutsiz."),
  press_to_handstand: userPhoto(14, "Kirolaria, hankak zabalik eskuko zutikakora igarotzen."),
  full_front_lever: userPhoto(15, "Kirolaria, barra baten azpian front lever-ari eutsiz."),
  dragon_flag: userPhoto(16, "Kirolaria, banku batean dragon flag egiten."),
  tucked_human_flag: userPhoto(17, "Kirolaria, gorputza bilduta human flag-ari eutsiz."),
  straddle_lsit: userPhoto(18, "Kirolaria, hankak zabalik L-sitari eutsiz."),
  pistol_squat: userPhoto(19, "Kirolaria, hanka bakarreko squat-a egiten."),
  muscle_up: userPhoto(20, "Kirolaria, barra baten gainean sostengatzen pisua gehituta."),
  human_flag: userPhoto(29, "Kirolaria, zutoin bertikal batean human flag osoari eutsiz."),
  freestanding_handstand: userPhoto(21, "Kirolaria, eskuko zutikakoari hormarik gabe eutsiz."),
  adv_tuck_front_lever: userPhoto(23, "Kirolaria, barra baten azpian front lever-ari gorputza bilduta eutsiz."),
  tuck_planche: userPhoto(24, "Kirolaria, tuck plancheari eutsiz."),
  tuck_front_lever: userPhoto(25, "Kirolaria, barra baxu batean gorputza bilduta dagoen posizio horizontala lantzen."),
  l_sit_floor: userPhoto(26, "Kirolaria, L-sitari eutsiz barra paraleloetan."),
  frogstand_crow: userPhoto(27, "Kirolaria, bele-jarrerari eutsiz."),
  back_lever_tuck: userPhoto(28, "Kirolaria, eraztunetan back lever-ari gorputza bilduta eutsiz."),
  one_arm_chinup_negatives: userPhoto(8, "Kirolaria, barra batean beso bakarreko dominada egiten."),
  archer_pullup: userPhoto(8, "Kirolaria, barra batean beso bakarreko dominada egiten."),
  typewriter_pullups: userPhoto(8, "Kirolaria, barra batean beso bakarreko dominada egiten."),
  bl_to_fl_raises: userPhoto(28, "Kirolaria, eraztunetan back lever-ari gorputza bilduta eutsiz."),
  hspu_wall: userPhoto(10, "Kirolaria, barra paraleloetan eskuko zutikako flexio batean jaisten."),
  adv_tuck_planche: userPhoto(22, "Kirolaria, bele-jarreraren aldaeren artean progresioan."),
  wall_handstand: userPhoto(21, "Kirolaria, eskuko zutikakoari hormarik gabe eutsiz."),
};

let skills = [];
let tierNames = {};
let activeTier = "all";
let activeSkill = null;
let skillProgressStorageAvailable = true;
let skillProgressStorageMessage = "";

function revealApp() {
  const isFirstOpen = document.documentElement.dataset.firstOpen === "true";
  const delay = isFirstOpen ? Math.max(0, 550 - (performance.now() - appStartedAt)) : 0;
  window.setTimeout(() => {
    document.body.classList.add("app-ready");
    document.documentElement.dataset.firstOpen = "false";
  }, delay);
}

function localProgressDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isValidProgressDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function isValidSkillProgressRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return false;
  if (
    typeof record.canDo !== "boolean" ||
    (record.achievedOn !== "" && !isValidProgressDate(record.achievedOn)) ||
    !record.prerequisites ||
    typeof record.prerequisites !== "object" ||
    Array.isArray(record.prerequisites) ||
    !Object.values(record.prerequisites).every((fulfilled) => typeof fulfilled === "boolean") ||
    (record.progressions !== undefined && (
      !record.progressions ||
      typeof record.progressions !== "object" ||
      Array.isArray(record.progressions) ||
      !Object.values(record.progressions).every((completed) => typeof completed === "boolean")
    )) ||
    !Array.isArray(record.entries)
  ) return false;
  return record.entries.every((entry) =>
    entry &&
    typeof entry.id === "string" &&
    isValidProgressDate(entry.date) &&
    Number.isSafeInteger(entry.value) &&
    entry.value > 0 &&
    ["seconds", "reps"].includes(entry.unit)
  );
}

function normalizeSkillProgressRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  const prerequisites = record.prerequisites && typeof record.prerequisites === "object" && !Array.isArray(record.prerequisites)
    ? Object.fromEntries(Object.entries(record.prerequisites).filter(([, value]) => typeof value === "boolean"))
    : {};
  const progressions = record.progressions && typeof record.progressions === "object" && !Array.isArray(record.progressions)
    ? Object.fromEntries(Object.entries(record.progressions).filter(([, value]) => typeof value === "boolean"))
    : {};
  const entries = Array.isArray(record.entries) ? record.entries.filter((entry) =>
    entry && typeof entry.id === "string" && isValidProgressDate(entry.date) &&
    Number.isSafeInteger(entry.value) && entry.value > 0 && ["seconds", "reps"].includes(entry.unit)
  ) : [];
  return {
    canDo: typeof record.canDo === "boolean" ? record.canDo : false,
    achievedOn: record.achievedOn === "" || isValidProgressDate(record.achievedOn) ? record.achievedOn : "",
    prerequisites,
    progressions,
    entries,
  };
}

function reportSkillProgressStorageError(error, message) {
  console.error(message, error);
  skillProgressStorageAvailable = false;
  skillProgressStorageMessage =
    "Ezin izan dira aurrerapenak kargatu edo gorde. Zure datuak ez galtzeko, ezin dira aldatu.";
  skillProgressStorageError.textContent = skillProgressStorageMessage;
  skillProgressStorageError.hidden = false;
  skillProgressStatus.textContent = skillProgressStorageMessage;
}

function loadSkillProgress() {
  try {
    const saved = localStorage.getItem(skillProgressStorageKey);
    if (saved === null) return {};
    let parsed;
    try { parsed = JSON.parse(saved); } catch { parsed = null; }
    const storedSkills = parsed?.skills && typeof parsed.skills === "object" && !Array.isArray(parsed.skills)
      ? parsed.skills
      : {};
    const normalizedSkills = Object.fromEntries(Object.entries(storedSkills)
      .map(([id, record]) => [id, normalizeSkillProgressRecord(record)])
      .filter(([, record]) => record !== null));
    const normalizedStore = { version: 1, skills: normalizedSkills };
    if (JSON.stringify(parsed) !== JSON.stringify(normalizedStore)) {
      localStorage.setItem(skillProgressStorageKey, JSON.stringify(normalizedStore));
      console.warn("Repaired incomplete saved skill progress records.");
    }
    return normalizedSkills;
  } catch (error) {
    reportSkillProgressStorageError(error, "Could not load skill progress.");
    return {};
  }
}

let skillProgress = {};

function getPose(skillId) {
  if (skillId.includes("flag")) return "flag";
  if (skillId.includes("iron_cross")) return "cross";
  if (skillId.includes("maltese") || skillId.includes("victorian")) return "maltese";
  if (skillId.includes("handstand") || skillId.includes("hspu") || skillId.includes("press_to_handstand")) return "handstand";
  if (skillId.includes("front_lever") || skillId.includes("bl_to_fl")) return "lever";
  if (skillId.includes("planche") || skillId.includes("90_degree")) return "planche";
  if (skillId.includes("sit") || skillId.includes("v_sit")) return "sit";
  if (skillId.includes("squat") || skillId.includes("jump")) return "legs";
  if (skillId.includes("360") || skillId.includes("muscle_up") || skillId.includes("pullup") || skillId.includes("chinup")) return "bar";
  if (skillId.includes("dragon_flag") || skillId.includes("back_lever")) return "lever";
  return "support";
}

function makeArtwork(pose, index) {
  const palettes = [
    ["#211719", "#422126", "#ef4444"],
    ["#23181b", "#49242b", "#ff6570"],
    ["#21191f", "#43242e", "#ee526b"],
    ["#241718", "#4b2426", "#ff5e4d"],
    ["#1e181d", "#43222b", "#ff5360"],
    ["#241718", "#4a2525", "#ff756b"],
  ];
  const [base, glow, accent] = palettes[index % palettes.length];
  const poseArt = {
    planche: `
      <path class="limb" d="M116 132 127 107 151 88 229 88 272 83 309 84"/>
      <path class="limb" d="M143 91 120 117 101 132M151 94 135 118 118 133"/>
      <path class="limb" d="M229 88 267 96 306 97"/>
      <circle class="head" cx="113" cy="84" r="10"/>`,
    lever: `
      <path class="equipment" d="M162 26h69m-58 0v25m39-25v25"/>
      <path class="limb" d="M174 51 174 69 202 84 258 82 300 78"/>
      <path class="limb" d="M174 55 163 49M190 54 192 48"/>
      <path class="limb" d="M257 82 287 97 310 96"/>
      <circle class="head" cx="163" cy="80" r="10"/>`,
    handstand: `
      <path class="limb" d="M162 141 167 119 171 99 166 75 169 51 163 32"/>
      <path class="limb" d="M167 126 145 137 129 140M170 126 190 137 204 140"/>
      <path class="limb" d="M168 54 145 62 130 74M168 54 190 61 203 73"/>
      <path class="limb" d="M163 32 148 24M163 32 177 22"/>
      <circle class="head" cx="164" cy="79" r="9"/>`,
    flag: `
      <path class="equipment" d="M112 24v122"/>
      <path class="limb" d="M133 77 163 76 200 77 250 76 292 74"/>
      <path class="limb" d="M133 105 165 103 199 98 247 95 289 91"/>
      <path class="limb" d="M200 77 229 60 259 59"/>
      <path class="limb" d="M200 98 229 112 258 113"/>
      <path class="limb" d="M133 77 112 72M133 105 112 110"/>
      <circle class="head" cx="302" cy="74" r="9"/>`,
    cross: `
      <path class="equipment" d="M126 25v32m75-32v32m-75-18h75"/>
      <path class="limb" d="M164 81 163 111 164 138"/>
      <path class="limb" d="M164 89 139 81 111 78M164 89 190 81 217 78"/>
      <path class="limb" d="M111 78 102 66M217 78 226 66"/>
      <path class="limb" d="M164 138 149 148M164 138 180 148"/>
      <circle class="head" cx="164" cy="68" r="9"/>`,
    maltese: `
      <path class="equipment" d="M149 24v38m73-38v38"/>
      <path class="limb" d="M113 85 146 84 178 87 230 86 273 88 302 86"/>
      <path class="limb" d="M148 84 133 65 124 54M148 84 163 64 169 54"/>
      <path class="limb" d="M230 86 257 104 284 106"/>
      <path class="limb" d="M178 87 197 106 224 108"/>
      <circle class="head" cx="105" cy="83" r="9"/>`,
    sit: `
      <path class="limb" d="M143 101 169 97 193 100 217 99 249 98 278 97"/>
      <path class="limb" d="M145 103 130 124 126 142M151 103 145 126 144 142"/>
      <path class="limb" d="M217 99 239 70 263 69M230 99 253 78 280 78"/>
      <path class="limb" d="M131 124 116 127M144 126 159 130"/>
      <circle class="head" cx="133" cy="87" r="9"/>`,
    legs: `
      <path class="limb" d="M160 73 183 94 202 103 219 82"/>
      <path class="limb" d="M202 103 216 122 236 139 263 140"/>
      <path class="limb" d="M198 103 187 122 168 139 144 140"/>
      <path class="limb" d="M181 94 156 99 139 111"/>
      <path class="limb" d="M157 100 151 120 144 140"/>
      <circle class="head" cx="157" cy="62" r="10"/>`,
    bar: `
      <path class="equipment" d="M111 38h112m-95 0v14m78-14v14"/>
      <path class="limb" d="M162 63 174 82 193 99 216 95 241 78"/>
      <path class="limb" d="M173 82 150 90 132 112 138 137"/>
      <path class="limb" d="M193 99 213 118 238 122 259 108"/>
      <path class="limb" d="M162 63 151 52M177 66 189 54"/>
      <circle class="head" cx="160" cy="58" r="9"/>`,
    support: `
      <path class="limb" d="M120 111 143 96 177 94 212 96 244 92 275 94"/>
      <path class="limb" d="M145 98 126 119 109 134M151 100 139 123 126 137"/>
      <path class="limb" d="M211 96 235 116 253 137M226 94 251 108 270 129"/>
      <path class="limb" d="M108 134h23m122 4h23"/>
      <circle class="head" cx="112" cy="101" r="9"/>`,
  };

  return `<svg viewBox="0 0 340 170" role="presentation" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="card-${index}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${base}"/><stop offset="1" stop-color="${glow}"/>
      </linearGradient>
      <radialGradient id="glow-${index}">
        <stop offset="0" stop-color="${accent}" stop-opacity=".18"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="340" height="170" fill="url(#card-${index})"/>
    <circle cx="252" cy="60" r="100" fill="url(#glow-${index})"/>
    <path d="M0 139h340M28 0v170m284-170v170" fill="none" stroke="#fff" stroke-opacity=".055"/>
    <path d="M0 34h340M0 119h340" fill="none" stroke="#fff" stroke-opacity=".035" stroke-dasharray="3 7"/>
    <g class="illustration-equipment">${poseArt[pose] || poseArt.support}</g>
    <path d="M29 151h39" stroke="${accent}" stroke-width="2"/>
    <circle cx="74" cy="151" r="2" fill="${accent}"/>
    <text x="29" y="24" fill="#f1f3eb" fill-opacity=".52" font-family="monospace" font-size="7" letter-spacing="1.5">MUGIMENDUAREN AZTERKETA / ${String(index + 1).padStart(2, "0")}</text>
    <style>
      .limb{fill:none;stroke:${accent};stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
      .head{fill:${accent}}
      .equipment{fill:none;stroke:#e6ecdb;stroke-opacity:.55;stroke-width:2}
    </style>
  </svg>`;
}

function getSkillProgress(skill) {
  const savedProgress = skillProgress[skill.id];
  if (savedProgress) {
    return { ...savedProgress, progressions: savedProgress.progressions || {} };
  }
  return {
    canDo: false,
    achievedOn: "",
    prerequisites: {},
    progressions: {},
    entries: [],
  };
}

function getSkillJourneyState(skill, progress = getSkillProgress(skill)) {
  const prerequisiteCount = skill.prerequisites.length;
  const fulfilledPrerequisites = getFulfilledPrerequisiteCount(skill, progress);
  const progressionCount = skill.progressions.length;
  const completedProgressions = skill.progressions.filter(
    (progression) => progress.progressions[progression] === true
  ).length;

  if (progress.canDo) {
    return { phase: "complete", label: "LORTUA", countText: "100%", percentage: 100 };
  }
  if (prerequisiteCount > 0 && fulfilledPrerequisites === 0) {
    return {
      phase: "not-started",
      label: "HASI GABE",
      countText: `0 / ${prerequisiteCount}`,
      percentage: 0,
    };
  }
  if (prerequisiteCount > 0 && fulfilledPrerequisites < prerequisiteCount) {
    return {
      phase: "prerequisites",
      label: "AURREBALDINTZAK",
      countText: `${fulfilledPrerequisites} / ${prerequisiteCount}`,
      percentage: Math.round((fulfilledPrerequisites / prerequisiteCount) * 100),
    };
  }
  if (progressionCount === 0 || (prerequisiteCount === 0 && completedProgressions === 0)) {
    return {
      phase: "not-started",
      label: "HASI GABE",
      countText: `0 / ${progressionCount}`,
      percentage: 0,
    };
  }
  return {
    phase: "progressions",
    label: "PROGRESIOAK",
    countText: `${completedProgressions} / ${progressionCount}`,
    percentage: Math.round((completedProgressions / progressionCount) * 100),
  };
}

function formatSkillProgressDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return `${year}ko ${basqueMonths[month - 1]} ${day}a`;
}

function getBestSkillMeasurements(progress) {
  const best = {};
  for (const entry of progress.entries) {
    if (!best[entry.unit] || entry.value > best[entry.unit].value) best[entry.unit] = entry;
  }
  return ["seconds", "reps"].filter((unit) => best[unit]).map((unit) => best[unit]);
}

function getFulfilledPrerequisiteCount(skill, progress = getSkillProgress(skill)) {
  return skill.prerequisites.filter((prerequisite) => progress.prerequisites[prerequisite]).length;
}

function getSkillProgressPreview(skill) {
  const progress = getSkillProgress(skill);
  const best = getBestSkillMeasurements(progress)
    .map((entry) => `${entry.value}${entry.unit === "seconds" ? " s" : " errep."}`);
  if (best.length) return `MARKA ${best.join(" · ")}`;
  if (progress.canDo && progress.achievedOn) {
    return `LORTUA · ${formatSkillProgressDate(progress.achievedOn)}`;
  }
  return "";
}

function createSkillJourneyIndicator(skill, isCard = false) {
  const indicator = document.createElement("div");
  indicator.className = isCard ? "skill-journey skill-card-journey" : "skill-journey";
  if (isCard) indicator.setAttribute("aria-hidden", "true");

  const heading = document.createElement("div");
  heading.className = "skill-journey-heading";
  const phase = document.createElement("span");
  phase.className = "skill-journey-phase";
  phase.dataset.journeyPhase = "";
  const count = document.createElement("span");
  count.className = "skill-journey-count";
  count.dataset.journeyCount = "";
  heading.append(phase, count);

  const track = document.createElement("div");
  track.className = "skill-journey-track";
  track.dataset.journeyTrack = "";
  if (!isCard) {
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
  }
  const fill = document.createElement("span");
  fill.className = "skill-journey-fill";
  fill.dataset.journeyFill = "";
  track.append(fill);
  indicator.append(heading, track);
  updateSkillJourneyIndicator(indicator, skill);
  return indicator;
}

function updateSkillJourneyIndicator(indicator, skill) {
  const journey = getSkillJourneyState(skill);
  indicator.dataset.phase = journey.phase;
  indicator.querySelector("[data-journey-phase]").textContent = journey.label;
  indicator.querySelector("[data-journey-count]").textContent = journey.countText;
  indicator.querySelector("[data-journey-fill]").style.width = `${journey.percentage}%`;
  const track = indicator.querySelector("[data-journey-track]");
  if (track.getAttribute("role") === "progressbar") {
    track.setAttribute("aria-label", `${skill.name} aurrerapena`);
    track.setAttribute("aria-valuenow", String(journey.percentage));
    track.setAttribute("aria-valuetext", `${journey.label}: ${journey.countText}`);
  }
}

function updateSkillProgressOverview() {
  const canDoCount = skills.filter((skill) => getSkillProgress(skill).canDo).length;
  const fulfilledCount = skills.reduce(
    (total, skill) => total + getFulfilledPrerequisiteCount(skill),
    0
  );
  const prerequisiteCount = skills.reduce((total, skill) => total + skill.prerequisites.length, 0);
  skillProgressOverview.textContent =
    `${canDoCount} / ${skills.length} TREBETASUN MENPERATUTA · ${fulfilledCount} / ${prerequisiteCount} BETETA`;
}

function updateSkillCardProgress(skill) {
  const trigger = [...skillGrid.querySelectorAll("[data-open-skill]")]
    .find((button) => button.dataset.openSkill === skill.id);
  const journey = trigger?.querySelector(".skill-card-journey");
  if (journey) updateSkillJourneyIndicator(journey, skill);
  const preview = trigger?.querySelector(".skill-progress-preview");
  if (preview) {
    preview.textContent = getSkillProgressPreview(skill);
    preview.hidden = !preview.textContent;
  }
  if (trigger) {
    const state = getSkillJourneyState(skill);
    trigger.setAttribute(
      "aria-label",
      `Ireki ${skill.name} trebetasunaren profila · ${state.label}, ${state.countText}`
    );
  }
}

function updateSkillProgressSummary(skill) {
  const progress = getSkillProgress(skill);
  const fulfilled = getFulfilledPrerequisiteCount(skill, progress);
  const prerequisiteCount = skill.prerequisites.length;
  const countText = prerequisiteCount
    ? `${fulfilled} / ${prerequisiteCount} BETETA`
    : "EZ DU AURREBALDINTZARIK";
  skillProgressPrerequisiteCount.textContent = countText;
  skillDialogPrerequisiteCount.textContent = countText;
  skillProgressJourney.replaceChildren(createSkillJourneyIndicator(skill));
  const prerequisitesComplete = !prerequisiteCount || fulfilled === prerequisiteCount;
  for (const checkbox of skillDialogProgressions.querySelectorAll("[data-progression-step]")) {
    checkbox.disabled = !skillProgressStorageAvailable || !prerequisitesComplete;
  }

  const best = getBestSkillMeasurements(progress)
    .map((entry) => `${entry.value} ${entry.unit === "seconds" ? "s" : "errep."}`);
  skillProgressBest.textContent = best.length
    ? `MARKA PERTSONALA · ${best.join(" · ")}`
    : "Oraindik ez duzu neurketarik gehitu.";
}

function renderSkillProgress(skill) {
  const progress = getSkillProgress(skill);
  skillProgressCanDo.checked = progress.canDo;
  skillProgressCanDo.disabled = !skillProgressStorageAvailable;
  skillProgressAchievedOn.value = progress.achievedOn;
  skillProgressAchievedOn.max = localProgressDate();
  skillProgressAchievedOn.disabled = !progress.canDo || !skillProgressStorageAvailable;
  skillProgressForm.querySelector('input[name="date"]').value = localProgressDate();
  skillProgressForm.querySelector('input[name="date"]').max = localProgressDate();
  for (const control of skillProgressForm.elements) {
    control.disabled = !skillProgressStorageAvailable;
  }

  skillDialogPrerequisites.replaceChildren(...skill.prerequisites.map((prerequisite) => {
    const item = document.createElement("li");
    const label = document.createElement("label");
    label.className = "prerequisite-check";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.prerequisite = prerequisite;
    checkbox.checked = progress.prerequisites[prerequisite] === true;
    checkbox.disabled = !skillProgressStorageAvailable;
    const text = document.createElement("span");
    text.textContent = prerequisite;
    label.append(checkbox, text);
    item.append(label);
    return item;
  }));

  const prerequisitesComplete = getFulfilledPrerequisiteCount(skill, progress) === skill.prerequisites.length;
  skillDialogProgressions.replaceChildren(...skill.progressions.map((progression) => {
    const item = document.createElement("li");
    const label = document.createElement("label");
    label.className = "progression-check";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.progressionStep = progression;
    checkbox.checked = progress.progressions[progression] === true;
    checkbox.disabled = !skillProgressStorageAvailable || !prerequisitesComplete;
    const text = document.createElement("span");
    text.textContent = progression;
    label.append(checkbox, text);
    item.append(label);
    return item;
  }));

  const entries = [...progress.entries].sort((a, b) =>
    b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
  );
  skillProgressHistory.replaceChildren(...entries.map((entry) => {
    const item = document.createElement("li");
    const date = document.createElement("time");
    date.dateTime = entry.date;
    date.textContent = formatSkillProgressDate(entry.date);
    const measurement = document.createElement("strong");
    measurement.textContent = `${entry.value} ${entry.unit === "seconds" ? "s" : "errep."}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "progress-remove-button";
    remove.dataset.removeProgressEntry = entry.id;
    remove.disabled = !skillProgressStorageAvailable;
    remove.setAttribute(
      "aria-label",
      `Ezabatu ${entry.value} ${entry.unit === "seconds" ? "segundoko" : "errepikapeneko"} erregistroa (${formatSkillProgressDate(entry.date)})`
    );
    remove.textContent = "EZABATU";
    item.append(date, measurement, remove);
    return item;
  }));
  skillProgressHistoryEmpty.hidden = entries.length > 0;
  updateSkillProgressSummary(skill);
  skillProgressStatus.textContent = skillProgressStorageAvailable
    ? "Aldaketak gailu honetan gordeta daude."
    : skillProgressStorageMessage;
}

function saveSkillProgress(skill, changes, renderProfile = true) {
  if (!skillProgressStorageAvailable) return false;
  const nextRecord = { ...getSkillProgress(skill), ...changes };
  const nextStore = {
    version: 1,
    skills: { ...skillProgress, [skill.id]: nextRecord },
  };
  try {
    localStorage.setItem(skillProgressStorageKey, JSON.stringify(nextStore));
  } catch (error) {
    reportSkillProgressStorageError(error, "Could not save skill progress.");
    if (activeSkill?.id === skill.id) renderSkillProgress(skill);
    return false;
  }

  skillProgress = nextStore.skills;
  if (activeSkill?.id === skill.id) {
    if (renderProfile) renderSkillProgress(skill);
    else updateSkillProgressSummary(skill);
  }
  updateSkillCardProgress(skill);
  updateSkillProgressOverview();
  skillProgressStatus.textContent = "Aldaketak gailu honetan gordeta daude.";
  return true;
}

function createSkillCard(skill, index) {
  const card = document.createElement("article");
  card.className = "skill-card";
  const trigger = document.createElement("button");
  trigger.className = "skill-card-trigger";
  trigger.type = "button";
  trigger.dataset.openSkill = skill.id;
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", "skill-dialog");
  const journeyState = getSkillJourneyState(skill);
  trigger.setAttribute(
    "aria-label",
    `Ireki ${skill.name} trebetasunaren profila · ${journeyState.label}, ${journeyState.countText}`
  );

  const photo = skillPhotos[skill.id];
  const artwork = document.createElement("div");
  artwork.className = "skill-artwork";
  artwork.dataset.skill = skill.id;
  artwork.setAttribute("role", "img");
  if (photo) {
    artwork.setAttribute("aria-label", photo.alt);
    const image = document.createElement("img");
    image.src = photo.src;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    artwork.append(image);
  } else {
    artwork.setAttribute("aria-label", `${skill.name} trebetasunaren mugimendu-ilustrazio originala`);
    artwork.innerHTML = makeArtwork(getPose(skill.id), index);
  }
  const tierBadge = document.createElement("span");
  tierBadge.className = `skill-tier tier-${skill.tier}`;
  tierBadge.textContent = skill.tier;
  artwork.append(tierBadge);

  const body = document.createElement("div");
  body.className = "skill-card-body";
  const titleRow = document.createElement("div");
  titleRow.className = "skill-title-row";
  const title = document.createElement("h3");
  title.className = "skill-title";
  title.textContent = skill.name;
  const tierLabel = document.createElement("span");
  tierLabel.className = `skill-tier-label tier-${skill.tier}`;
  tierLabel.textContent = tierNames[skill.tier] || skill.tier;
  titleRow.append(title, tierLabel);

  const muscles = document.createElement("p");
  muscles.className = "skill-muscle-preview";
  muscles.textContent = skill.muscles.join(" · ");

  const journey = createSkillJourneyIndicator(skill, true);
  const progressPreview = document.createElement("p");
  progressPreview.className = "skill-progress-preview";
  progressPreview.textContent = getSkillProgressPreview(skill);
  progressPreview.hidden = !progressPreview.textContent;

  body.append(titleRow, muscles, journey, progressPreview);
  if (photo?.artist && photo.license && photo.sourceUrl && photo.licenseUrl) {
    const credit = document.createElement("p");
    credit.className = "photo-credit";
    const sourceLink = document.createElement("a");
    sourceLink.href = photo.sourceUrl;
    sourceLink.target = "_blank";
    sourceLink.rel = "noopener noreferrer";
    sourceLink.textContent = `ARGAZKIA / ${photo.artist}`;
    const licenseLink = document.createElement("a");
    licenseLink.href = photo.licenseUrl;
    licenseLink.target = "_blank";
    licenseLink.rel = "noopener noreferrer";
    licenseLink.textContent = photo.license;
    credit.append(sourceLink, document.createTextNode(" · "), licenseLink);
    body.append(credit);
  }
  const action = document.createElement("span");
  action.className = "skill-card-action";
  action.textContent = "IKUSI TREBETASUNA ↗";
  body.append(action);
  trigger.append(artwork, body);
  card.append(trigger);
  return card;
}

function normalizeRelatedText(value) {
  return value.toLocaleLowerCase()
    .replace(/°/g, " degree ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function getPreviousSkills(skill) {
  const relatedText = [...skill.prerequisites, ...skill.progressions].map(normalizeRelatedText);
  const skillTierIndex = tierOrder.indexOf(skill.tier);
  return skills
    .filter((candidate) => candidate.id !== skill.id)
    .filter((candidate) => tierOrder.indexOf(candidate.tier) <= skillTierIndex)
    .filter((candidate) => {
      const names = [candidate.name, ...(skillNameAliases[candidate.id] || [])]
        .map(normalizeRelatedText);
      return names.some((name) => name && relatedText.some((text) => text.includes(name)));
    })
    .sort((a, b) =>
      tierOrder.indexOf(a.tier) - tierOrder.indexOf(b.tier) ||
      a.name.localeCompare(b.name)
    );
}

function renderSkillProfile(skill) {
  activeSkill = skill;
  skillDialogTitle.textContent = skill.name;
  skillDialogTier.textContent = `MAILA ${skill.tier} / ${tierNames[skill.tier] || skill.tier}`;

  const focusKey = flexibilityFocusSkills.has(skill.id)
    ? "flexibility"
    : balancedFocusSkills.has(skill.id) ? "balanced" : "strength";
  const focus = focusDetails[focusKey];
  skillDialogFocus.textContent = focus.label;
  skillDialogFocus.className = `focus-badge focus-${focusKey}`;
  skillDialogFocusNote.textContent = focus.note;

  const activeRegions = new Set(getMuscleGroups(skill.muscles).flatMap((group) => group.regions));
  for (const region of skillBodyMap.querySelectorAll("[data-region]")) {
    region.classList.toggle("is-active", activeRegions.has(region.dataset.region));
  }
  const muscleGroups = getMuscleGroups(skill.muscles);
  skillBodyMap.querySelector("#body-map-description").textContent =
    `${skill.name} trebetasunean lantzen diren gihar-taldeak: ${muscleGroups.map((group) => group.label.toLocaleLowerCase()).join(", ")}.`;
  skillDialogMuscles.replaceChildren(...muscleGroups.map((group) => {
    const tag = document.createElement("span");
    tag.className = "muscle-tag";
    tag.textContent = group.label;
    return tag;
  }));

  const previousSkills = getPreviousSkills(skill);
  skillDialogRelated.replaceChildren(...previousSkills.map((relatedSkill) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "related-skill-link";
    button.dataset.relatedSkill = relatedSkill.id;
    button.setAttribute("aria-label", `Ireki ${relatedSkill.name} trebetasunaren profila`);
    button.textContent = `${relatedSkill.name} · MAILA ${relatedSkill.tier}`;
    item.append(button);
    return item;
  }));
  skillDialogRelatedEmpty.hidden = previousSkills.length > 0;
  renderSkillProgress(skill);
}

let lastSkillTrigger = null;

function openSkillProfile(skill, trigger) {
  if (trigger) lastSkillTrigger = trigger;
  renderSkillProfile(skill);
  if (!skillDialog.open) {
    skillDialog.showModal();
  } else {
    skillDialogClose.focus();
  }
}

function renderSkills() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const visible = skills
    .map((skill, index) => ({ skill, index }))
    .filter(({ skill }) => activeTier === "all" || skill.tier === activeTier)
    .filter(({ skill }) => muscleGroupFilter.value === "all"
      || getMuscleGroups(skill.muscles).some((group) => group.id === muscleGroupFilter.value))
    .filter(({ skill }) => {
      if (!query) return true;
      const searchable = [
        skill.name,
        skill.tier,
        ...skill.muscles,
        ...skill.prerequisites,
        ...skill.progressions,
      ].join(" ").toLocaleLowerCase();
      return searchable.includes(query);
    })
    .sort((a, b) => tierOrder.indexOf(a.skill.tier) - tierOrder.indexOf(b.skill.tier) || a.skill.name.localeCompare(b.skill.name));

  skillGrid.replaceChildren(...visible.map(({ skill, index }) => createSkillCard(skill, index)));
  resultsCount.textContent = `${visible.length} TREBETASUN`;
  noResults.hidden = visible.length > 0;
  skillGrid.hidden = visible.length === 0;
  updateSkillProgressOverview();
}

function setTier(tier) {
  activeTier = tier;
  for (const button of tierButtons) {
    const isActive = button.dataset.tier === tier;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  }
  renderSkills();
}

async function loadSkills() {
  try {
    await (window.TRAINING_CLOUD_READY || Promise.resolve());
    skillProgress = loadSkillProgress();
    const response = await fetch("./skills-data.json");
    if (!response.ok) throw new Error(`Could not load skills data (${response.status}).`);
    const data = await response.json();
    if (!Array.isArray(data.skills) || !data.meta?.tier_labels) {
      throw new Error("Skills data is missing its skill list or tier labels.");
    }
    skills = data.skills;
    tierNames = data.meta.tier_labels;
    for (const tier of Object.keys(tierNames)) {
      const button = tierButtons.find((entry) => entry.dataset.tier === tier);
      if (button) {
        const label = tierNames[tier].split("(")[0].trim().toUpperCase();
        const count = skills.filter((skill) => skill.tier === tier).length;
        button.querySelector(".tier-name").textContent = label;
        button.querySelector(".tier-count").textContent = String(count);
        button.setAttribute("aria-label", `${tier} ${tierNames[tier]}, ${count} trebetasun`);
      }
    }
    tierButtons[0].querySelector("small").textContent = String(skills.length);
    renderSkills();
  } catch (error) {
    console.error("Could not load calisthenics skill progressions.", error);
    resultsCount.textContent = "DATUAK EZIN KARGATU";
    noResults.querySelector("h2").textContent = "Ezin izan dugu trebetasunen liburutegia kargatu";
    noResults.querySelector("p").textContent = "Egiaztatu Interneteko konexioa eta saiatu berriro.";
    noResults.hidden = false;
    skillGrid.hidden = true;
  } finally {
    revealApp();
  }
}

skillGrid.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-open-skill]");
  if (!trigger) return;
  const skill = skills.find((entry) => entry.id === trigger.dataset.openSkill);
  if (skill) openSkillProfile(skill, trigger);
});
skillDialog.addEventListener("change", (event) => {
  if (!activeSkill || !skillProgressStorageAvailable) return;
  const target = event.target;
  if (target.matches("[data-prerequisite]")) {
    const progress = getSkillProgress(activeSkill);
    const prerequisites = {
      ...progress.prerequisites,
      [target.dataset.prerequisite]: target.checked,
    };
    saveSkillProgress(activeSkill, { prerequisites }, false);
  } else if (target.matches("[data-progression-step]")) {
    const progress = getSkillProgress(activeSkill);
    const progressions = {
      ...progress.progressions,
      [target.dataset.progressionStep]: target.checked,
    };
    saveSkillProgress(activeSkill, { progressions }, false);
  } else if (target === skillProgressCanDo) {
    const progress = getSkillProgress(activeSkill);
    saveSkillProgress(activeSkill, {
      canDo: target.checked,
      achievedOn: target.checked ? progress.achievedOn || localProgressDate() : progress.achievedOn,
    });
  } else if (target === skillProgressAchievedOn) {
    if (target.value && (!isValidProgressDate(target.value) || target.value > localProgressDate())) {
      renderSkillProgress(activeSkill);
      skillProgressStatus.textContent = "Aukeratu gaurkoa edo lehenagoko data bat.";
      return;
    }
    saveSkillProgress(activeSkill, { achievedOn: target.value });
  }
});
skillProgressForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!activeSkill || !skillProgressStorageAvailable || !skillProgressForm.reportValidity()) return;

  const data = new FormData(skillProgressForm);
  const date = String(data.get("date"));
  const value = Number(data.get("value"));
  const unit = String(data.get("unit"));
  if (
    !isValidProgressDate(date) ||
    date > localProgressDate() ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    !["seconds", "reps"].includes(unit)
  ) {
    skillProgressStatus.textContent = "Sartu gaurkoa edo lehenagoko data bat, eta zenbaki oso positibo bat.";
    return;
  }
  const progress = getSkillProgress(activeSkill);
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    date,
    value,
    unit,
  };
  if (saveSkillProgress(activeSkill, { entries: [...progress.entries, entry] })) {
    skillProgressForm.reset();
    skillProgressForm.querySelector('input[name="date"]').value = localProgressDate();
  }
});
skillDialog.addEventListener("click", (event) => {
  const removeTrigger = event.target.closest("[data-remove-progress-entry]");
  if (removeTrigger && activeSkill) {
    const progress = getSkillProgress(activeSkill);
    const entries = progress.entries.filter((entry) => entry.id !== removeTrigger.dataset.removeProgressEntry);
    if (entries.length !== progress.entries.length && saveSkillProgress(activeSkill, { entries })) {
      skillProgressForm.querySelector('button[type="submit"]').focus();
    }
    return;
  }
  const relatedTrigger = event.target.closest("[data-related-skill]");
  if (relatedTrigger) {
    const skill = skills.find((entry) => entry.id === relatedTrigger.dataset.relatedSkill);
    if (skill) openSkillProfile(skill);
  } else if (event.target === skillDialog) {
    skillDialog.close();
  }
});
skillDialogClose.addEventListener("click", () => skillDialog.close());
skillDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    skillDialog.close();
  }
});
skillDialog.addEventListener("close", () => {
  if (lastSkillTrigger?.isConnected) lastSkillTrigger.focus();
  lastSkillTrigger = null;
  activeSkill = null;
});
searchInput.addEventListener("input", renderSkills);
muscleGroupFilter.addEventListener("change", renderSkills);
tierButtons.forEach((button) => button.addEventListener("click", () => setTier(button.dataset.tier)));
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault();
    searchInput.focus();
  }
});
loadSkills();

if ("serviceWorker" in navigator && !window.TRAINING_LIVE_PREVIEW) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the offline app worker.", error);
    });
  });
}
