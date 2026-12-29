# Контракт ядра и хостов

Один импортируемый TypeScript-пакет для браузерного редактора, расширения VS Code и программного агента. Ниже — целевой публичный интерфейс. Имена функций и назначение согласованы; форму Result и внутреннее устройство пакета агент может выбрать.

| Функция                     | Вход                                                                        | Результат                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| parseDocument               | Полный текст PG                                                             | Проверенный GraphDocument с графом, раскладкой, ревизией и историей. При ошибке — диагностическое сообщение с местом ошибки.                     |
| serializeDocument           | Проверенный GraphDocument                                                   | Полный текст одного PG-файла в UTF-8 при записи.                                                                                                 |
| readGraph                   | Текст PG                                                                    | Текст узлов и связей с их метаданными до строки служебного блока. Раскладка и история в ответ не включаются.                                     |
| applyAction                 | Документ, {actor, expectedRevision, ops}                                    | Новый документ и ревизия. Все команды проходят вместе. Отсутствие изменений сохраняет ревизию. При конфликте возвращается текущий номер ревизии. |
| applyActionWithConfirmation | Геттер актуального документа, действие, необязательный колбэк подтверждения | Асинхронный вариант для хоста; до удаления каждого узла вызывает колбэк. Отказ отменяет всю пачку.                                               |
| importGraph                 | Документ, текст логического PG, {actor, expectedRevision}                   | Разница оформляется как одно действие. У прежних ID сохраняется раскладка, для удалённых сущностей их раскладка очищается.                       |
| undo                        | Документ, {actor, expectedRevision}                                         | Новая запись с undoOf и восстановление данных по истории.                                                                                        |
| redo                        | Документ, {actor, expectedRevision}                                         | Новая запись с redoOf и повтор ранее отменённого действия.                                                                                       |

### Один вызов из браузера или агента

```ts
const action = {
  actor: "user",
  expectedRevision: 4,
  ops: [{ op: "layout.setNodePosition", id: "pay", pos: [300, 80] }],
};
const result = applyAction(documentAtRevision4, action);
```

Ожидаемое состояние — ревизия 5, позиция pay равна [300,80]. В поле changes нового события значение before равно [240,0]. Повторный вызов с ожидаемой ревизией 4 против документа ревизии 5 получает конфликт. Для программного агента хост предоставляет номер ревизии рядом с логическим PG отдельным полем, чтобы агент мог передать expectedRevision без чтения журнала.

### Создание и изменение через колбэк

`createNode(factory)` один раз вызывает фабрику без аргументов. `updateNode(node, updater)` передаёт в колбэк текущие `node.data` и возвращает узел с результатом, сохраняя ID и позицию. Оба метода возвращают `Promise<Node<TData> | null>`. Колбэк может вернуть значение сразу или асинхронно. Возврат `null` означает отмену, а исключение отклоняет промис. Колбэк обновления должен обращаться с полученными данными как с неизменяемыми.

```ts
import { createNode, updateNode } from "graph-editor-kit";

const node = await createNode(() => ({
  id: "cache",
  position: [120, 80] as const,
  data: { name: "Кеш", ttl: 60 },
}));
if (node) {
  const updated = await updateNode(node, (data) => ({ ...data, ttl: 120 }));
}
```

Типы колбэков экспортируются как `NodeFactory<TData>` и `NodeUpdater<TData>`. В демо фабрика ждёт отправки модального окна, а обновляющий колбэк открывает его с текущими значениями. Другой хост может получить данные по сети. После успешного ввода хост проверяет актуальность исходного документа и фиксирует результат одним вызовом `applyAction`. Для данных с методом `toPGString` подходят `addNodeOps` и `updateNodeDataOp`.

### Пользовательский тип данных узла

`Node<TData>` содержит постоянный `id`, позицию `position: Position | null` и данные `data: TData`. Координаты берутся из `layout.pos[id]`, а `null` включает автоматическое размещение. Для записи в свойство `payload` тип данных реализует `PgSerializable` с методом `toPGString(): string`. Ядро помещает результат в одно строковое свойство PG `payload` и само экранирует строку. Формат содержимого выбирает приложение.

```ts
import {
  addNodeOps,
  applyAction,
  readNode,
  updateNodeDataOp,
  type GraphDocument,
  type Node,
  type PgSerializable,
} from "graph-editor-kit";

class Note implements PgSerializable {
  constructor(readonly text: string) {}

  toPGString(): string {
    return this.text;
  }

  static fromPGString(text: string): Note {
    return new Note(text);
  }
}

function addNote(document: GraphDocument) {
  const note: Node<Note> = {
    id: "review",
    position: [300, 80],
    data: new Note("Проверить оплату"),
  };
  const added = applyAction(document, {
    actor: "user",
    expectedRevision: document.revision,
    ops: addNodeOps(note, ["note"]),
  });
  if (!added.ok) return added;

  const saved = readNode(added.document, note.id, Note);
  return applyAction(added.document, {
    actor: "user",
    expectedRevision: added.revision,
    ops: [updateNodeDataOp(saved.id, new Note(saved.data.text + " сегодня"))],
  });
}
```

При чтении приложение выбирает `DataReader<TData>`, например по метке в `document.graph.nodes[id].labels`. Метод `fromPGString` проверяет содержимое и восстанавливает экземпляр. Для старых узлов без `payload` можно передать дополнительный метод `fromLegacyNode(node)`: он получает копию ID, меток и свойств, из которых может построить данные. Чтение сохраняет ревизию. Ошибки чтения и сериализации содержат ID узла.

`addNodeOps` возвращает команды создания узла и, при заданной позиции, его размещения для одного действия. `updateNodeDataOp` заменяет только `payload`. Для перемещения используется прежняя команда `layout.setNodePosition`. После успешного действия полный PG возвращает `serializeDocument(result.document)`.

### Подтверждение удаления узла

```ts
import { applyActionWithConfirmation } from "graph-editor-kit";
import type {
  GraphDocument,
  Action,
  NodeDeletionRequest,
  ActionResult,
} from "graph-editor-kit";

// Контракт экспортируемой функции:
// applyActionWithConfirmation(
//   getDocument: () => GraphDocument,
//   action: Action,
//   options?: {
//     confirmNodeDeletion?: (request: NodeDeletionRequest) => boolean | Promise<boolean>
//   }
// ): Promise<ActionResult>

let currentDocument: GraphDocument = openedDocument;
const original = currentDocument;
const result = await applyActionWithConfirmation(
  () => currentDocument,
  {
    actor: "user",
    expectedRevision: original.revision,
    ops: [{ op: "node.remove", id: "pay" }],
  },
  {
    confirmNodeDeletion: ({ node, connectedEdges }) =>
      showDeletionDialog(node, connectedEdges),
  },
);
// showDeletionDialog принадлежит хосту и возвращает boolean или Promise<boolean>.
if (result.ok && currentDocument === original)
  currentDocument = result.document;
```

`NodeDeletionRequest` содержит копии `node` и `connectedEdges`. Для нескольких удалений в пачке колбэк вызывается последовательно для каждого узла с учётом предыдущих команд этой пачки. `true` разрешает продолжить, `false` возвращает результат с `cancelled: true` и не применяет пачку. Ошибки колбэка возвращаются в `error`; неверная пачка и конфликт ревизии отклоняются до показа подтверждения. Если документ изменился или был заменён во время ожидания, возвращается `conflict: true` с текущей ревизией.

Геттер должен возвращать один и тот же неизменяемый объект документа, пока документ не изменился; при изменении или открытии другого файла хост заменяет объект. Перед применением возвращённого результата хост повторно проверяет идентичность документа, как в примере. Ядро не записывает документ и не блокирует файл: при работе с общим файлом проверка и атомарная запись остаются ответственностью хоста. Если колбэк не передан, подтверждение отключено. Обычный синхронный `applyAction` также не вызывает колбэк.

### Подключение интерфейса

Временное движение на холсте обрабатывается локально. На отпускании указателя браузер передаёт ядру одно действие. Хост сохраняет полный текст через serializeDocument; readGraph используется для контекста агента. При записи в общий файл проверку актуальности и атомарную запись обеспечивает хост.

В перспективе расширение VS Code использует CustomTextEditorProvider, TextDocument и Webview с тем же холстом. Хост синхронизирует обновления документа и визуального состояния. При проектировании адаптера отдельно согласовать поведение системного Undo VS Code и долговечной истории PG, чтобы одна отмена не применялась дважды.

Справка: [формат PG](https://pg-format.github.io/specification/), [HTML-узлы React Flow](https://reactflow.dev/examples/nodes/custom-node), [связи React Flow](https://reactflow.dev/learn/customization/custom-edges), [редакторы VS Code](https://code.visualstudio.com/api/extension-guides/custom-editors).
