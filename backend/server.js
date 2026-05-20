const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const pool = require("./db");

const app = express();

app.use(cors());
app.use(express.json());

function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Access denied. No token provided." });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ message: "Invalid token." });
    }

    req.user = user;
    next();
  });
}

app.get("/", (req, res) => {
  res.send("XCCA Backend API is running.");
});

app.get("/api", (req, res) => {
  res.json({ message: "XCCA API is running." });
});

async function createTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      username VARCHAR(50) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      user_id VARCHAR(50),
      role VARCHAR(20) DEFAULT 'user'
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS reservations (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_name VARCHAR(100) NOT NULL,
      venue VARCHAR(150) NOT NULL,
      reservation_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      organization_name VARCHAR(100) NOT NULL,
      status VARCHAR(20) DEFAULT 'Pending'
    );
  `);

  const adminCheck = await pool.query(
    "SELECT * FROM users WHERE username = $1",
    ["admin"]
  );

  if (adminCheck.rows.length === 0) {
    const hashedPassword = await bcrypt.hash("admin123", 10);

    await pool.query(
      `
      INSERT INTO users (name, username, password, user_id, role)
      VALUES ($1, $2, $3, $4, $5)
      `,
      ["Administrator", "admin", hashedPassword, "ADMIN001", "admin"]
    );

    console.log("Default admin account created.");
  }
}

app.post("/api/register", async (req, res) => {
  try {
    const { name, username, password, userId } = req.body;

    if (!name || !username || !password || !userId) {
      return res.status(400).json({ message: "Please fill all fields." });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const existingUser = await pool.query(
      "SELECT * FROM users WHERE username = $1",
      [username]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({ message: "Username already exists." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
      `
      INSERT INTO users (name, username, password, user_id, role)
      VALUES ($1, $2, $3, $4, $5)
      `,
      [name, username, hashedPassword, userId, "user"]
    );

    res.json({ message: "Account created successfully. Please login." });
  } catch (err) {
    console.error("Registration error:", err);
    res.status(500).json({ message: "Registration failed.", error: err.message });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    const result = await pool.query(
      "SELECT * FROM users WHERE username = $1",
      [username]
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(400).json({ message: "Invalid username or password." });
    }

    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      return res.status(400).json({ message: "Invalid username or password." });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role
      }
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Login failed.", error: err.message });
  }
});

app.get("/api/reservations", authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        reservations.id,
        users.name,
        users.username,
        reservations.event_name AS "eventName",
        reservations.venue,
        TO_CHAR(reservations.reservation_date, 'YYYY-MM-DD') AS date,
        TO_CHAR(reservations.start_time, 'HH24:MI') AS "startTime",
        TO_CHAR(reservations.end_time, 'HH24:MI') AS "endTime",
        reservations.organization_name AS "organizationName",
        reservations.status
      FROM reservations
      JOIN users ON reservations.user_id = users.id
      ORDER BY reservations.reservation_date DESC, reservations.start_time DESC
    `);

    res.json(result.rows);
  } catch (err) {
    console.error("Load reservations error:", err);
    res.status(500).json({ message: "Failed to load reservations.", error: err.message });
  }
});

app.post("/api/reservations", authenticateToken, async (req, res) => {
  try {
    const { eventName, venue, date, startTime, endTime, organizationName } = req.body;

    if (!eventName || !venue || !date || !startTime || !endTime || !organizationName) {
      return res.status(400).json({ message: "Please complete all reservation details." });
    }

    if (startTime >= endTime) {
      return res.status(400).json({ message: "End time must be later than start time." });
    }

    const conflict = await pool.query(
      `
      SELECT * FROM reservations
      WHERE venue = $1
      AND reservation_date = $2
      AND status IN ('Pending', 'Approved')
      AND $3::time < end_time
      AND $4::time > start_time
      `,
      [venue, date, startTime, endTime]
    );

    if (conflict.rows.length > 0) {
      return res.status(409).json({
        message: "Conflict detected. This venue is already reserved during that time range."
      });
    }

    await pool.query(
      `
      INSERT INTO reservations
      (user_id, event_name, venue, reservation_date, start_time, end_time, organization_name, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'Pending')
      `,
      [
        req.user.id,
        eventName,
        venue,
        date,
        startTime,
        endTime,
        organizationName
      ]
    );

    res.json({ message: "Reservation submitted and is pending approval." });
  } catch (err) {
    console.error("Create reservation error:", err);
    res.status(500).json({ message: "Failed to create reservation.", error: err.message });
  }
});

app.put("/api/reservations/:id", authenticateToken, async (req, res) => {
  try {
    const { eventName, venue, date, startTime, endTime, organizationName } = req.body;
    const reservationId = req.params.id;

    if (!eventName || !venue || !date || !startTime || !endTime || !organizationName) {
      return res.status(400).json({ message: "Please complete all reservation details." });
    }

    if (startTime >= endTime) {
      return res.status(400).json({ message: "End time must be later than start time." });
    }

    const check = await pool.query(
      "SELECT * FROM reservations WHERE id = $1",
      [reservationId]
    );

    const reservation = check.rows[0];

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found." });
    }

    if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
      return res.status(403).json({ message: "You can only edit your own reservation." });
    }

    const conflict = await pool.query(
      `
      SELECT * FROM reservations
      WHERE id != $1
      AND venue = $2
      AND reservation_date = $3
      AND status IN ('Pending', 'Approved')
      AND $4::time < end_time
      AND $5::time > start_time
      `,
      [reservationId, venue, date, startTime, endTime]
    );

    if (conflict.rows.length > 0) {
      return res.status(409).json({
        message: "Conflict detected. This venue is already reserved during that time range."
      });
    }

    await pool.query(
      `
      UPDATE reservations
      SET 
        event_name = $1,
        venue = $2,
        reservation_date = $3,
        start_time = $4,
        end_time = $5,
        organization_name = $6,
        status = 'Pending'
      WHERE id = $7
      `,
      [
        eventName,
        venue,
        date,
        startTime,
        endTime,
        organizationName,
        reservationId
      ]
    );

    res.json({ message: "Reservation updated and set back to Pending." });
  } catch (err) {
    console.error("Update reservation error:", err);
    res.status(500).json({ message: "Failed to update reservation.", error: err.message });
  }
});

app.put("/api/reservations/:id/approve", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Admin access only." });
    }

    const result = await pool.query(
      "UPDATE reservations SET status = 'Approved' WHERE id = $1 RETURNING *",
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Reservation not found." });
    }

    res.json({ message: "Reservation approved." });
  } catch (err) {
    console.error("Approve reservation error:", err);
    res.status(500).json({ message: "Failed to approve reservation.", error: err.message });
  }
});

app.delete("/api/reservations/:id", authenticateToken, async (req, res) => {
  try {
    const check = await pool.query(
      "SELECT * FROM reservations WHERE id = $1",
      [req.params.id]
    );

    const reservation = check.rows[0];

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found." });
    }

    if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
      return res.status(403).json({ message: "You can only delete your own reservation." });
    }

    await pool.query(
      "DELETE FROM reservations WHERE id = $1",
      [req.params.id]
    );

    res.json({ message: "Reservation deleted." });
  } catch (err) {
    console.error("Delete reservation error:", err);
    res.status(500).json({ message: "Failed to delete reservation.", error: err.message });
  }
});

const PORT = process.env.PORT || 5000;

createTables()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error("Failed to initialize database tables:", err);
  });
