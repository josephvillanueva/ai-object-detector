const PLURALS = {
  person: "people",
  mouse: "mice",
  knife: "knives",
  sheep: "sheep",
  skis: "pairs of skis",
  scissors: "pairs of scissors",
  broccoli: "pieces of broccoli",
};
const SINGULARS = {
  skis: "skis",
  scissors: "scissors",
  broccoli: "broccoli",
};
const NUMBERS = ["", "", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const plural = (label) =>
  PLURALS[label] ?? (/(s|sh|ch|x)$/.test(label) ? `${label}es` : `${label}s`);

const phrase = ({ label, count }) => {
  if (count > 1) return `${NUMBERS[count] ?? count} ${plural(label)}`;
  return SINGULARS[label] ?? `${/^[aeiou]/.test(label) ? "an" : "a"} ${label}`;
};

/** [{ label: "person", count: 1 }, { label: "cup", count: 2 }] -> "a person and two cups" */
export const describe = (objects) => {
  const words = objects.map(phrase);
  if (words.length < 2) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
};
