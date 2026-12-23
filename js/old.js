// Runs even where the tool itself cannot: tells the owner of an old browser what to do.
(function () {
  var fine = true, line, main;
  try { new RegExp("(?<=a)b"); fine = "HTMLDialogElement" in window && "noModule" in document.createElement("script"); } catch (error) { fine = false; }
  if (fine) return;
  line = document.createElement("p"); line.className = "notice"; line.id = "too-old";
  line.appendChild(document.createTextNode("متصفحك أقدم من أن يشغّل الأداة. حدّث الجهاز، أو افتحها من متصفح Chrome أو Safari من عام 2023 أو أحدث."));
  main = document.getElementsByTagName("main")[0]; main.insertBefore(line, main.firstChild);
})();
