const COLOR = "#ffb000";
const INK = "#1c1400";

export const renderPredictions = (predictions, ctx) => {
  const { width: stageWidth, height: stageHeight } = ctx.canvas;
  ctx.clearRect(0, 0, stageWidth, stageHeight);

  // Sized to the video, so labels stay readable whatever the camera sends.
  const fontSize = Math.max(16, Math.round(stageWidth / 42));
  const pad = Math.round(fontSize * 0.45);
  ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = Math.max(3, Math.round(stageWidth / 320));

  predictions.forEach(({ bbox, class: label, score }) => {
    const [x, y, width, height] = bbox;
    const text = `${label} ${Math.round(score * 100)}%`;

    ctx.strokeStyle = COLOR;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, fontSize / 2);
    ctx.stroke();

    // Put the label above the box when there is room, otherwise inside it.
    const labelHeight = fontSize + pad * 2;
    const labelWidth = ctx.measureText(text).width + pad * 2;
    const labelX = Math.min(Math.max(0, x), Math.max(0, stageWidth - labelWidth));
    const labelY = y >= labelHeight + 4 ? y - labelHeight - 4 : Math.max(0, y) + 8;

    ctx.fillStyle = COLOR;
    ctx.beginPath();
    ctx.roundRect(labelX, labelY, labelWidth, labelHeight, labelHeight / 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.fillText(text, labelX + pad, labelY + labelHeight / 2 + 1);
  });
};
