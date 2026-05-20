const API_URL = "https://xcca-reservation-new.onrender.com/api";

let currentUser = JSON.parse(sessionStorage.getItem("currentUser")) || null;

function getToken() {
  return sessionStorage.getItem("token");
}

function showTab(tabId) {
  const protectedTabs = ["homeTab", "reservationsTab"];

  if (protectedTabs.includes(tabId) && !currentUser) {
    alert("Please login first.");
    tabId = "loginTab";
  }

  if (tabId === "adminTab") {
    if (!currentUser || currentUser.role !== "admin") {
      alert("Admin access only.");
      return;
    }
  }

  document.querySelectorAll(".tab").forEach(tab => {
    tab.classList.remove("active");
  });

  document.getElementById(tabId).classList.add("active");

  if (tabId === "reservationsTab" || tabId === "adminTab") {
    loadReservations();
  }
}

function updateNavigation() {
  const isLoggedIn = Boolean(currentUser);
  const isAdmin = currentUser && currentUser.role === "admin";

  document.getElementById("loginNav").classList.toggle("hidden", isLoggedIn);
  document.getElementById("signupNav").classList.toggle("hidden", isLoggedIn);
  document.getElementById("homeNav").classList.toggle("hidden", !isLoggedIn);
  document.getElementById("reservationsNav").classList.toggle("hidden", !isLoggedIn);
  document.getElementById("adminNav").classList.toggle("hidden", !isAdmin);
  document.getElementById("logoutNav").classList.toggle("hidden", !isLoggedIn);

  const welcomeText = document.getElementById("welcomeText");

  if (welcomeText) {
    welcomeText.innerText = currentUser
      ? `Welcome, ${currentUser.name}`
      : "Welcome Guest";
  }
}

async function register() {
  const name = document.getElementById("name").value.trim();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value.trim();
  const userId = document.getElementById("userId").value.trim();

  if (!name || !username || !password || !userId) {
    alert("Please fill all fields.");
    return;
  }

  if (password.length < 6) {
    alert("Password must be at least 6 characters.");
    return;
  }

  try {
    const response = await fetch(`${API_URL}/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ name, username, password, userId })
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.message || "Registration failed.");
      return;
    }

    alert(data.message || "Account created successfully! Please login.");

    document.getElementById("name").value = "";
    document.getElementById("username").value = "";
    document.getElementById("password").value = "";
    document.getElementById("userId").value = "";

    showTab("loginTab");
  } catch (error) {
    console.error(error);
    alert("Registration failed. Make sure your backend is running.");
  }
}

async function login() {
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value.trim();

  if (!username || !password) {
    alert("Please enter your username and password.");
    return;
  }

  try {
    const response = await fetch(`${API_URL}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ username, password })
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.message || "Invalid username or password.");
      return;
    }

    sessionStorage.setItem("token", data.token);
    sessionStorage.setItem("currentUser", JSON.stringify(data.user));

    currentUser = data.user;

    document.getElementById("loginUsername").value = "";
    document.getElementById("loginPassword").value = "";

    updateNavigation();
    await loadReservations();

    alert(currentUser.role === "admin" ? "Admin login successful." : "User login successful.");
    showTab("homeTab");
  } catch (error) {
    console.error(error);
    alert("Login failed. Make sure your backend is running.");
  }
}

function logout() {
  currentUser = null;
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("currentUser");

  updateNavigation();
  clearReservationForm();

  alert("You have logged out.");
  showTab("loginTab");
}

async function addReservation() {
  if (!currentUser) {
    alert("Please login first.");
    return;
  }

  const venue = document.getElementById("venue").value;
  const eventName = document.getElementById("eventName").value.trim();
  const date = document.getElementById("date").value;
  const startTime = document.getElementById("startTime").value;
  const endTime = document.getElementById("endTime").value;
  const organizationName = document.getElementById("organizationName").value.trim();

  if (!venue || !eventName || !date || !startTime || !endTime || !organizationName) {
    alert("Please complete all reservation details.");
    return;
  }

  if (startTime >= endTime) {
    alert("End time must be later than start time.");
    return;
  }

  try {
    const response = await fetch(`${API_URL}/reservations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${getToken()}`
      },
      body: JSON.stringify({
        venue,
        eventName,
        date,
        startTime,
        endTime,
        organizationName
      })
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.message || "Failed to create reservation.");
      return;
    }

    alert(data.message || "Reservation submitted and is pending approval.");

    clearReservationForm();
    await loadReservations();
  } catch (error) {
    console.error(error);
    alert("Failed to create reservation.");
  }
}

async function loadReservations() {
  const myTable = document.getElementById("myReservations");
  const allTable = document.getElementById("allReservations");
  const adminTable = document.getElementById("adminReservations");

  if (!myTable || !allTable || !adminTable) return;

  myTable.innerHTML = "";
  allTable.innerHTML = "";
  adminTable.innerHTML = "";

  if (!currentUser || !getToken()) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/reservations`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${getToken()}`
      }
    });

    const reservations = await response.json();

    if (!response.ok) {
      alert(reservations.message || "Failed to load reservations.");
      return;
    }

    reservations.forEach(reservation => {
      allTable.innerHTML += `
        <tr>
          <td>${reservation.name}</td>
          <td>${reservation.eventName}</td>
          <td>${reservation.venue}</td>
          <td>${reservation.date}</td>
          <td>${reservation.startTime}</td>
          <td>${reservation.endTime}</td>
          <td>${reservation.organizationName}</td>
          <td>${reservation.status}</td>
        </tr>
      `;

      if (reservation.username === currentUser.username) {
        myTable.innerHTML += `
          <tr>
            <td>${reservation.eventName}</td>
            <td>${reservation.venue}</td>
            <td>${reservation.date}</td>
            <td>${reservation.startTime}</td>
            <td>${reservation.endTime}</td>
            <td>${reservation.organizationName}</td>
            <td>${reservation.status}</td>
            <td>
              <button onclick="editReservation(${reservation.id})">Edit</button>
              <button class="delete-btn" onclick="deleteReservation(${reservation.id})">
                Delete
              </button>
            </td>
          </tr>
        `;
      }

      if (currentUser.role === "admin") {
        adminTable.innerHTML += `
          <tr>
            <td>${reservation.name}</td>
            <td>${reservation.eventName}</td>
            <td>${reservation.venue}</td>
            <td>${reservation.date}</td>
            <td>${reservation.startTime}</td>
            <td>${reservation.endTime}</td>
            <td>${reservation.organizationName}</td>
            <td>${reservation.status}</td>
            <td>
              <button class="approve-btn" onclick="approveReservation(${reservation.id})">
                Approve
              </button>
              <button class="delete-btn" onclick="deleteReservation(${reservation.id})">
                Delete
              </button>
            </td>
          </tr>
        `;
      }
    });

    if (myTable.innerHTML === "") {
      myTable.innerHTML = `
        <tr>
          <td colspan="8">No reservations created yet.</td>
        </tr>
      `;
    }

    if (allTable.innerHTML === "") {
      allTable.innerHTML = `
        <tr>
          <td colspan="8">No reservations available yet.</td>
        </tr>
      `;
    }

    if (currentUser.role === "admin" && adminTable.innerHTML === "") {
      adminTable.innerHTML = `
        <tr>
          <td colspan="9">No reservations available yet.</td>
        </tr>
      `;
    }
  } catch (error) {
    console.error(error);
    alert("Failed to load reservations.");
  }
}

async function deleteReservation(id) {
  if (!currentUser) {
    alert("Please login first.");
    return;
  }

  if (!confirm("Are you sure you want to delete this reservation?")) {
    return;
  }

  try {
    const response = await fetch(`${API_URL}/reservations/${id}`, {
      method: "DELETE",
      headers: {
        "Authorization": `Bearer ${getToken()}`
      }
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.message || "Delete failed.");
      return;
    }

    alert(data.message || "Reservation deleted.");
    await loadReservations();
  } catch (error) {
    console.error(error);
    alert("Delete failed.");
  }
}

async function editReservation(id) {
  try {
    const response = await fetch(`${API_URL}/reservations`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${getToken()}`
      }
    });

    const reservations = await response.json();
    const reservation = reservations.find(r => r.id === id);

    if (!reservation) {
      alert("Reservation not found.");
      return;
    }

    const newEventName = prompt("Edit Event Name:", reservation.eventName);
    const newVenue = prompt("Edit Venue:", reservation.venue);
    const newDate = prompt("Edit Date YYYY-MM-DD:", reservation.date);
    const newStartTime = prompt("Edit Start Time HH:MM:", reservation.startTime);
    const newEndTime = prompt("Edit End Time HH:MM:", reservation.endTime);
    const newOrganizationName = prompt("Edit Organization Name:", reservation.organizationName);

    if (!newEventName || !newVenue || !newDate || !newStartTime || !newEndTime || !newOrganizationName) {
      alert("Edit cancelled or incomplete.");
      return;
    }

    if (newStartTime >= newEndTime) {
      alert("End time must be later than start time.");
      return;
    }

    const updateResponse = await fetch(`${API_URL}/reservations/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${getToken()}`
      },
      body: JSON.stringify({
        eventName: newEventName,
        venue: newVenue,
        date: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        organizationName: newOrganizationName
      })
    });

    const data = await updateResponse.json();

    if (!updateResponse.ok) {
      alert(data.message || "Failed to update reservation.");
      return;
    }

    alert(data.message || "Reservation updated and set back to Pending.");
    await loadReservations();
  } catch (error) {
    console.error(error);
    alert("Failed to edit reservation.");
  }
}

async function approveReservation(id) {
  if (!currentUser || currentUser.role !== "admin") {
    alert("Admin access only.");
    return;
  }

  try {
    const response = await fetch(`${API_URL}/reservations/${id}/approve`, {
      method: "PUT",
      headers: {
        "Authorization": `Bearer ${getToken()}`
      }
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.message || "Approval failed.");
      return;
    }

    alert(data.message || "Reservation approved.");
    await loadReservations();
  } catch (error) {
    console.error(error);
    alert("Approval failed.");
  }
}

function clearReservationForm() {
  document.getElementById("venue").value = "";
  document.getElementById("eventName").value = "";
  document.getElementById("date").value = "";
  document.getElementById("startTime").value = "";
  document.getElementById("endTime").value = "";
  document.getElementById("organizationName").value = "";
}

updateNavigation();

if (currentUser) {
  showTab("homeTab");
  loadReservations();
} else {
  showTab("loginTab");
}
