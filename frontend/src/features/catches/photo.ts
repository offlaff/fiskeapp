const MAX_SIDE = 1600;

// Makes the photo smaller before it is sent, which matters with poor coverage.
// Drawing it again also leaves out where it was taken. The server does both
// again, because it cannot trust that this happened.
export async function shrinkPhoto(file: File) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser cannot draw");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

export async function toBlob(dataUrl: string) {
  return (await fetch(dataUrl)).blob();
}
