import type { Entity } from "graph-editor-kit";

// All symbols share a 120 × 72 view box, both in the picker and on the canvas.
export const shapes: [id: string, title: string, path: string][] = [
  ["process", "Процесс", "M6 6H114V66H6Z"],
  ["decision", "Решение", "M60 3 116 36 60 69 4 36Z"],
  [
    "terminal",
    "Начало / конец",
    "M35 10H85A26 26 0 0 1 85 62H35A26 26 0 0 1 35 10Z",
  ],
  ["subprocess", "Подпроцесс", "M5 7H115V65H5Z M16 7V65 M104 7V65"],
  ["input-output", "Ввод / вывод", "M23 7H116L97 65H4Z"],
  ["manual-input", "Ручной ввод", "M6 27 114 6V65H6Z"],
  ["manual-operation", "Ручная операция", "M4 8H116L98 64H22Z"],
  ["preparation", "Подготовка", "M22 7H98L116 36 98 65H22L4 36Z"],
  ["delay", "Задержка", "M7 8H79A28 28 0 0 1 79 64H7Z"],
  ["document", "Документ", "M6 7H114V55C80 32 48 82 6 57Z"],
  [
    "documents",
    "Пакет документов",
    "M21 5H114V50H108V11H21Z M13 13H105V55H99V19H13Z M5 21H96V59C65 42 40 78 5 59Z",
  ],
  ["connector", "Соединитель", "M60 4A32 32 0 1 1 60 68A32 32 0 1 1 60 4Z"],
  ["off-page", "Переход на страницу", "M15 6H105V44L60 68 15 44Z"],
  ["merge", "Слияние", "M7 7H113L60 67Z"],
  ["extract", "Извлечение", "M60 5 113 65H7Z"],
  ["collate", "Сопоставление", "M13 6H107L60 36 107 66H13L60 36Z"],
  ["sort", "Сортировка", "M60 3 115 36 60 69 5 36Z M5 36H115"],
  ["display", "Дисплей", "M22 7H94Q128 36 94 65H22L5 36Z"],
  ["stored-data", "Хранимые данные", "M24 7H111Q87 36 111 65H24Q-9 36 24 7Z"],
  [
    "internal-storage",
    "Оперативная память",
    "M6 6H114V66H6Z M21 6V66 M6 20H114",
  ],
  [
    "database",
    "База данных",
    "M13 15C13 0 107 0 107 15V56C107 72 13 72 13 56Z M13 15C13 31 107 31 107 15",
  ],
  [
    "disk",
    "Дисковый массив",
    "M17 13C17 0 103 0 103 13V59C103 72 17 72 17 59Z M17 13C17 27 103 27 103 13 M17 29C17 43 103 43 103 29 M17 44C17 58 103 58 103 44",
  ],
  [
    "queue",
    "Очередь",
    "M20 11H98C116 11 116 61 98 61H20C1 61 1 11 20 11Z M98 11C79 11 79 61 98 61 M31 12V60 M46 12V60 M61 12V60",
  ],
  [
    "cloud",
    "Облако",
    "M25 60C-2 60 0 27 24 27C26 9 43 6 54 14C66 -2 92 4 95 24C121 23 124 60 99 60Z",
  ],
  [
    "server",
    "Сервер",
    "M16 6H104V66H16Z M16 26H104 M16 46H104 M24 16H31 M24 36H31 M24 56H31",
  ],
  [
    "desktop",
    "Рабочая станция",
    "M8 6H112V52H8Z M53 52H67L70 63H84V67H36V63H50Z",
  ],
  [
    "mobile",
    "Телефон",
    "M48 4H72Q78 4 78 10V62Q78 68 72 68H48Q42 68 42 62V10Q42 4 48 4Z M43 15H77 M43 56H77 M57 62H63",
  ],
  [
    "browser",
    "Веб-приложение",
    "M7 7H113V65H7Z M7 22H113 M14 15H18 M23 15H27 M32 15H36",
  ],
  [
    "actor",
    "Пользователь",
    "M60 5A10 10 0 1 1 60 25A10 10 0 1 1 60 5Z M60 25V46L42 66 M60 46 78 66 M37 34H83",
  ],
  ["component", "Компонент", "M23 7H112V65H23Z M8 17H37V27H8Z M8 44H37V54H8Z"],
  ["package", "Пакет", "M6 9H46L56 21H114V64H6Z M6 21H56"],
  [
    "deployment-node",
    "Узел развёртывания",
    "M7 21 29 6H113V50L92 66H7Z M7 21H92L113 6 M92 21V66",
  ],
  [
    "message",
    "Сообщение",
    "M5 8H115V64H5Z M5 8 60 43 115 8 M5 64 43 33 M115 64 77 33",
  ],
  ["note", "Примечание", "M16 5H85L104 24V67H16Z M85 5V24H104"],
  [
    "laptop",
    "Ноутбук",
    "M20 8H100V50H20Z M20 50 5 61V65H115V61L100 50Z M5 61H115",
  ],
  [
    "interface",
    "Интерфейс",
    "M73 13A23 23 0 1 1 73 59A23 23 0 1 1 73 13Z M8 36H50",
  ],
];

const shapeIds = new Set(shapes.map(([id]) => id));

export function nodeShape(props?: Entity["props"]) {
  const values = props?.diagramShape;
  return values?.length === 1 &&
    typeof values[0] === "string" &&
    shapeIds.has(values[0])
    ? values[0]
    : "";
}
