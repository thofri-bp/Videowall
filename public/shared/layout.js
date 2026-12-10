(function (root) {
  const ORIENTATIONS = ["landscape", "portrait"];
  const DEFAULT_LAYOUT = { fit: "max", position: "center", scalePercent: 100, rotation: 0 };

  function getOrientation(width, height) {
    return height > width ? "portrait" : "landscape";
  }

  function getLayout(item, orientation) {
    return { ...DEFAULT_LAYOUT, ...(item?.layouts?.[orientation] || {}) };
  }

  function getAlignment(position) {
    const value = position || "center";
    return {
      x: value.includes("left") ? 0 : (value.includes("right") ? 1 : 0.5),
      y: value.includes("top") ? 0 : (value.includes("bottom") ? 1 : 0.5)
    };
  }

  // Returns size and center point (relative to the area) of the unrotated media element.
  // For 90°/270° the available space is swapped, so the rotated result fits the area.
  function computeLayout({ areaWidth, areaHeight, mediaWidth, mediaHeight, layout }) {
    const rotation = Number(layout.rotation || 0);
    const quarterTurn = rotation % 180 !== 0;
    const availableWidth = quarterTurn ? areaHeight : areaWidth;
    const availableHeight = quarterTurn ? areaWidth : areaHeight;
    const sourceWidth = mediaWidth || availableWidth;
    const sourceHeight = mediaHeight || availableHeight;

    let width = availableWidth;
    let height = availableHeight;
    if (layout.fit !== "stretch") {
      const ratios = [availableWidth / sourceWidth, availableHeight / sourceHeight];
      let baseScale = Math.min(...ratios);
      if (layout.fit === "cover") baseScale = Math.max(...ratios);
      if (layout.fit === "original") baseScale = 1;
      const scale = baseScale * Math.max(10, Number(layout.scalePercent || 100)) / 100;
      width = sourceWidth * scale;
      height = sourceHeight * scale;
    }

    const boxWidth = quarterTurn ? height : width;
    const boxHeight = quarterTurn ? width : height;
    const alignment = getAlignment(layout.position);
    return {
      width,
      height,
      rotation,
      centerX: (areaWidth - boxWidth) * alignment.x + boxWidth / 2,
      centerY: (areaHeight - boxHeight) * alignment.y + boxHeight / 2
    };
  }

  function applyLayout(element, box, offset = 0) {
    element.style.width = `${box.width}px`;
    element.style.height = `${box.height}px`;
    element.style.left = `${offset + box.centerX}px`;
    element.style.top = `${offset + box.centerY}px`;
    element.style.transform = `translate(-50%, -50%) rotate(${box.rotation}deg)`;
  }

  function getMediaSize(element) {
    return {
      mediaWidth: element.naturalWidth || element.videoWidth || 0,
      mediaHeight: element.naturalHeight || element.videoHeight || 0
    };
  }

  function isMediaReady(element) {
    return element.tagName === "VIDEO" ? element.readyState >= 1 : element.complete;
  }

  root.VideoWallLayout = {
    ORIENTATIONS,
    DEFAULT_LAYOUT,
    getOrientation,
    getLayout,
    computeLayout,
    applyLayout,
    getMediaSize,
    isMediaReady
  };
})(window);
