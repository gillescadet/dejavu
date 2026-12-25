// Scales the 1280x720 stage to fill the window. The body shares its background colour,
// so on a screen that is not 16:9 the margins do not show.
export function fitStage(stage) {
  const fit = () => {
    const scale = Math.min(innerWidth / 1280, innerHeight / 720);
    const x = (innerWidth - 1280 * scale) / 2;
    const y = (innerHeight - 720 * scale) / 2;
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  addEventListener('resize', fit);
  fit();
}
