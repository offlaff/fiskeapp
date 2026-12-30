async function getCurrentUser() {
  const response = await fetch("/users/me");
  const data = await response.json();
  console.log(data);
  return data;
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = value == null ? "" : String(value);
  return element.innerHTML;
}

// Weight or length can be missing. Returns "" then.
function getMeasure(value, unit) {
  return value == null ? "" : `${value}${unit}`;
}

function getSafeImageUrl(value) {
  if (!value) {
    return "";
  }

  try {
    const imageUrl = new URL(value, window.location.origin);
    if (imageUrl.protocol !== "http:" && imageUrl.protocol !== "https:") {
      return "";
    }
    return imageUrl.href;
  } catch (err) {
    return "";
  }
}

// Sends a catch form. Returns the server's answer, or null after telling the
// user what went wrong. The form keeps its contents either way.
async function sendCatchForm(url, method, formData) {
  let response;
  let data;
  try {
    response = await fetch(url, { method, body: formData });
    data = await response.json();
  } catch (err) {
    alert("Fikk ikke kontakt med serveren. Prøv igjen.");
    return null;
  }

  if (data.success) {
    return data;
  }
  if (response.status === 401 || data.message === "Invalid token") {
    alert(
      "Du er logget ut. Logg inn på nytt i en ny fane, og prøv igjen her.",
    );
  } else if (Array.isArray(data.errors) && data.errors.length > 0) {
    alert(data.errors.map((error) => error.msg).join("\n"));
  } else {
    alert("Noe gikk galt. Fangsten er ikke lagret.");
  }
  return null;
}
