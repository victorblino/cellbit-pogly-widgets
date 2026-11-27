var card = document.getElementById("card");

function onLiveVariableUpdate(name, value) {
  if (name === "icon") return document.getElementById("icon").src = "https://cdn.vicli.dev/gta-6/icons/" + value + ".png";
  var el = document.getElementById(name);
  if (el) el.textContent = value;
  else card.style.setProperty("--" + name, value);
}
