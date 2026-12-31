let pins = [];
let map = null;
let templocation = 0;
const zoomLevel = 15.5;
let markers = [];
let user = null;
const site = window.location.pathname.split("/")[2];

const myFetch = (url, config) => {
  const modifiedUrl = `/s/${site}${url}`;
  return fetch(modifiedUrl, config);
};

const clusterGroupOptions = {
  zoomToBoundsOnClick: true,
  showCoverageOnHover: false,
  maxClusterRadius: 80,
};

const clusterGroup = new L.MarkerClusterGroup({
  ...clusterGroupOptions,
});

function initMap() {
  const northEast = L.latLng(...window.coords.northeast);
  const southWest = L.latLng(...window.coords.southwest);
  map = L.map("map", {
    zoomControl: false,
    maxBounds: L.latLngBounds(southWest, northEast),
    minZoom: 14,
  }).setView(window.coords.center, zoomLevel);

  // map.touchZoom.disable(); disable for telefonbrukerar?
  map.doubleClickZoom.disable();
  // map.scrollWheelZoom.disable();
  map.boxZoom.disable();
  map.keyboard.disable();
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
}
async function start() {
  initMap();
  await getMe();
  await executeSearch();
}
start();

async function getMe() {
  const response = await myFetch("/users/me");
  const data = await response.json();
  console.log(data);
  if (data.username) {
    user = data;
  } else {
    console.log("is not logged in");
  }
}

function getPins() {
  myFetch("/pins")
    .then((a) => {
      return a.json();
    })
    .then((result) => {
      pins = result;
      onGotPins();
    });
}
function onGotPins() {
  pins.forEach((pin) => {
    // addMarker(pin);
    // addTableRow(pin);
    addCard(pin);
  });
}

function capitalizeFirstLetter(str) {
  if (!str) {
    return "";
  }
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function addCard(pin) {
  const cardList = document.getElementById("cardList");
  const date = new Date(pin.date);
  const formattedDate = date.toLocaleDateString("no-NB");

  const fishCard = document.createElement("div");
  fishCard.className = "fishCard";
  fishCard.setAttribute("role", "link");
  const cardUrl = `/s/${site}/pin/${pin.id}`;

  fishCard.addEventListener("click", () => {
    window.location.href = cardUrl;
  });
  const leftSide = document.createElement("div");
  const editBtn = document.createElement("a");
  editBtn.href = `/s/${site}/edit/${pin.id}`;
  editBtn.className = "btn btn-warning btn-sm edit-btn ";
  editBtn.dataset.id = pin.id;
  editBtn.textContent = "Rediger";
  const catchInfo = document.createElement("h3");
  catchInfo.className = "h4";
  catchInfo.textContent = [
    getMeasure(pin.weight, "kg"),
    pin.speciesName ?? "Ukjent fiskeslag",
  ]
    .filter(Boolean)
    .join(" - ");

  const dateAndName = document.createElement("h4");
  dateAndName.className = "h6";
  dateAndName.textContent = [pin.name, formattedDate]
    .filter(Boolean)
    .join(" - ");

  const extraCatchInfo = document.createElement("span");
  extraCatchInfo.className = "h6";
  extraCatchInfo.textContent = [
    getMeasure(pin.length, "cm"),
    capitalizeFirstLetter(pin.bait),
  ]
    .filter(Boolean)
    .join(" - ");
  if (pin.baitInfo) {
    const baitInfo = document.createElement("span");
    baitInfo.className = "text-muted";
    baitInfo.textContent = ` ${capitalizeFirstLetter(pin.baitInfo)}`;
    extraCatchInfo.appendChild(baitInfo);
  }
  if (user && user.role === "admin") {
    leftSide.appendChild(editBtn);
  }
  leftSide.appendChild(catchInfo);
  leftSide.appendChild(dateAndName);
  leftSide.appendChild(extraCatchInfo);
  const rightSide = document.createElement("div");

  const imageUrl = getSafeImageUrl(pin.image);
  if (imageUrl) {
    const catchImage = document.createElement("div");
    catchImage.style.backgroundImage = `url("${imageUrl}")`;

    const imgSrc = document.createElement("img");
    imgSrc.src = imageUrl;

    rightSide.appendChild(catchImage);
    rightSide.appendChild(imgSrc);
  } else {
    rightSide.style.display = "flex";
    rightSide.style.justifyContent = "center";
    rightSide.style.alignItems = "center";
    rightSide.textContent = "Ingen bilde";
  }

  fishCard.appendChild(leftSide);
  fishCard.appendChild(rightSide);
  cardList.appendChild(fishCard);
}

function addMarker(pin) {
  if (pin.latitude == null || pin.longitude == null) {
    return; // Hidden, or never given. The catch is in the list.
  }
  const marker = L.marker([pin.latitude, pin.longitude]);
  const markerIcon = marker.options.icon;
  const iconSize = 20;
  markerIcon.options.shadowSize = [0, 0];
  markerIcon.options.iconAnchor = [9, 20];
  markerIcon.options.iconSize = [iconSize * 0.7, iconSize];
  marker.setIcon(markerIcon);
  console.log(marker);
  markers.push(marker);
  const date = new Date(pin.date);
  const formatted = new Intl.DateTimeFormat("no-NB", {
    dateStyle: "full",
  }).format(date);
  const imageUrl = getSafeImageUrl(pin.image);
  marker.bindPopup(
    `<div style="display: flex; gap: 1rem; "> ${
      imageUrl
        ? `<a href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer">
           <img style="width: 75px; height: 75px; object-fit: contain; margin: auto;" src="${escapeHtml(imageUrl)}">
         </a>`
        : ""
    }
    <table class="popupTable"> 
     <tr>
        <td class="light-text">Vekt:</td>
        <td><strong>${escapeHtml(getMeasure(pin.weight, "kg") || "-")}</strong></td>
        </tr>
        <tr>
        <td class="light-text">Lengde:</td>
        <td>${escapeHtml(getMeasure(pin.length, "cm") || "-")}</td>
        </tr>
       
        <tr>
        <td class="light-text">Agn:</td>
        <td>${escapeHtml(capitalizeFirstLetter(pin.bait) || "-")}</td>
        </tr>
        <tr>
        <td class="light-text">Fisker:</td>
        <td>${escapeHtml(pin.name || "Ikke oppgitt")}</td>
        </tr>
        <tr>
        <td class="light-text">Dato:</td>
        <td>${capitalizeFirstLetter(formatted)}</td>
        </tr>
    </table>
    </div>
    `,
  );
}

let tempLocation = null;
async function savePinToDatabase({
  latitude,
  longitude,
  length,
  weight,
  bait,
  name,
  date,
  image,
  baitInfo,
}) {
  try {
    const formData = new FormData();
    formData.append("lat", latitude);
    formData.append("lng", longitude);
    formData.append("length", length);
    formData.append("weight", weight);
    formData.append("bait", bait);
    formData.append("name", name);
    formData.append("date", date);
    formData.append("baitInfo", baitInfo);
    if (image) {
      formData.append("image", image);
    }
    const response = await myFetch("/pins/add-pins", {
      method: "POST",
      credentials: "same-origin",
      mode: "cors",
      cache: "no-cache",
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Server error: ${response.status}`);
    }

    const data = await response.json();
    console.log("Pin saved successfully:", formData);
    return formData;
  } catch (error) {
    console.error("Failed to save pin:", error);
  }
}

const closeBtn1 = document.querySelector(".close");
const closeBtn2 = document.querySelector(".closebtn");

function closeBtnClick() {
  const modalElement = document.querySelector(".modal");
  modalElement.style.display = "none";
}

let latestSearchId = 0;

async function executeSearch() {
  const cardList = document.getElementById("cardList");
  const searchInput = document.getElementById("searchInput").value;
  const years = [...document.querySelectorAll(".year-filter:checked")].map(
    (input) => Number(input.value),
  );
  const searchId = ++latestSearchId;

  const response = await myFetch("/pins/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ search: searchInput, year: years }),
  });

  const data = await response.json();
  if (searchId !== latestSearchId) {
    return; // A newer search has started, so this answer is out of date.
  }
  if (!response.ok) {
    console.error("Search failed:", data);
    return;
  }

  const results = data.results || [];
  cardList.innerHTML = "";
  markers.forEach((marker) => {
    clusterGroup.removeLayer(marker);
  });
  map.removeLayer(clusterGroup);
  markers = [];
  getAvgWeight(results);
  if (results.length === 0) {
    cardList.innerHTML = `<tr><td>Ingen resultat</td></tr>`;
  } else {
    results
      .sort((a, b) => b.weight - a.weight)
      .forEach((pin) => {
        addCard(pin);
        addMarker(pin);
      });
    markers.forEach((clusterItem) => {
      clusterGroup.addLayer(clusterItem);
    });
    map.addLayer(clusterGroup);
    hideLoggedInElements();
  }
}

function getAvgWeight(pinsList) {
  let avgEl = document.getElementById("avgWeight");
  const numbers = pinsList
    .filter((pin) => pin.weight != null)
    .map((pin) => Number(pin.weight));

  if (numbers.length === 0) {
    avgEl.textContent = "Snittvekt: —";
    return;
  }

  const sum = numbers.reduce((a, b) => a + b, 0);
  const avg = sum / numbers.length;

  avgEl.textContent = `Snittvekt: ${avg.toFixed(2)}kg`;
}

document
  .getElementById("searchButton")
  .addEventListener("click", executeSearch);
document
  .getElementById("searchInput")
  .addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      executeSearch();
    }
  });
document.querySelectorAll(".year-filter").forEach((input) => {
  input.addEventListener("change", executeSearch);
});
