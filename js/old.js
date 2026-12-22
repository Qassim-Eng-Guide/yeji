// Runs even where the tool itself cannot: tells the owner of an old browser what to do.
(function () {
  var fine = true;
  try { new RegExp("(?<=a)b"); fine = "HTMLDialogElement" in window && "noModule" in document.createElement("script"); } catch (error) { fine = false; }
  if (fine) return;
  var line = document.getElementById("working");
  line.hidden = false;
  line.textContent = "متصفحك أقدم من أن يشغّل الأداة. حدّث الجهاز، أو افتحها من متصفح Chrome أو Safari من عام 2023 أو أحدث.";
})();
