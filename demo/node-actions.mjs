import { nodeShape } from "./shapes.mjs";

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export function nextNodeId(nodes) {
  let number = 1;
  while (own(nodes, `node${number}`)) number++;
  return `node${number}`;
}

export function nodeFormValues(node, nodes) {
  const shape = nodeShape(node?.props);
  const properties = Object.fromEntries(
    Object.entries(node?.props ?? {}).filter(
      ([key]) => key !== "name" && !(shape && key === "diagramShape"),
    ),
  );
  return {
    id: node?.id ?? nextNodeId(nodes),
    name: node && own(node.props, "name") ? String(node.props.name[0]) : "",
    shape,
    labelsText: JSON.stringify(node?.labels ?? ["task"]),
    propertiesText: JSON.stringify(properties, null, 2),
  };
}

export function nodeFormData(node, values) {
  if (!values.id.length) throw new Error("Укажите ID узла.");
  let labels, properties;
  try {
    labels = JSON.parse(values.labelsText);
  } catch {
    throw new Error("Метки должны быть JSON-массивом строк.");
  }
  if (
    !Array.isArray(labels) ||
    labels.some((label) => typeof label !== "string" || !label.length) ||
    new Set(labels).size !== labels.length
  ) {
    throw new Error("Метки должны быть непустыми строками без повторов.");
  }
  try {
    properties = JSON.parse(values.propertiesText);
  } catch {
    throw new Error("Свойства должны быть JSON-объектом.");
  }
  if (
    !properties ||
    typeof properties !== "object" ||
    Array.isArray(properties)
  )
    throw new Error("Свойства должны быть JSON-объектом.");
  if (own(properties, "name"))
    throw new Error(
      "Название укажите в отдельном поле, без свойства name в JSON.",
    );
  if (node && values.id !== node.id)
    throw new Error("ID существующего узла изменить нельзя.");
  const initialName =
    node && own(node.props, "name") ? String(node.props.name[0]) : "";
  if (node && values.name === initialName && own(node.props, "name")) {
    properties.name = node.props.name;
  } else if (values.name !== "") {
    properties.name = [values.name];
  }
  if (values.shape) {
    if (own(properties, "diagramShape"))
      throw new Error(
        "Для выбора фигуры удалите diagramShape из других свойств.",
      );
    properties.diagramShape = [values.shape];
  }
  for (const [key, list] of Object.entries(properties)) {
    if (
      !key ||
      !Array.isArray(list) ||
      !list.length ||
      !list.every(
        (value) =>
          typeof value === "string" ||
          typeof value === "boolean" ||
          Number.isFinite(value),
      )
    )
      throw new Error("Некорректное свойство " + key);
  }
  return { labels, props: properties };
}

export function nodeCommands(previous, { id, data, position }) {
  const { labels, props } = data;
  if (!previous)
    return [
      { op: "node.add", id, labels, props },
      { op: "layout.setNodePosition", id, pos: position },
    ];
  return [
    {
      op: "node.update",
      id,
      set: props,
      unset: Object.keys(previous.props).filter((key) => !own(props, key)),
      addLabels: labels.filter((label) => !previous.labels.includes(label)),
      dropLabels: previous.labels.filter((label) => !labels.includes(label)),
    },
  ];
}
