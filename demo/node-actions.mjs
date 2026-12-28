const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export function nextNodeId(nodes) {
  let number = 1;
  while (own(nodes, `node${number}`)) number++;
  return `node${number}`;
}

export function nodeFormValues(node, nodes) {
  const properties = Object.fromEntries(
    Object.entries(node?.props ?? {}).filter(([key]) => key !== "name"),
  );
  return {
    id: node?.id ?? nextNodeId(nodes),
    name: node && own(node.props, "name") ? String(node.props.name[0]) : "",
    labelsText: JSON.stringify(node?.labels ?? ["task"]),
    propertiesText: JSON.stringify(properties, null, 2),
  };
}

// Translate a complete form into one action; the core validates the resulting values.
export function nodeFormCommands(node, values, position) {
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
  if (!node)
    return [
      { op: "node.add", id: values.id, labels, props: properties },
      { op: "layout.setNodePosition", id: values.id, pos: position },
    ];
  return [
    {
      op: "node.update",
      id: node.id,
      set: properties,
      unset: Object.keys(node.props).filter((key) => !own(properties, key)),
      addLabels: labels.filter((label) => !node.labels.includes(label)),
      dropLabels: node.labels.filter((label) => !labels.includes(label)),
    },
  ];
}
