const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const { sql, poolPromise } = require("./db");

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

app.post("/api/register", async (req, res) => {
  try {
    const { name, username, password, userId } = req.body;

    if (!name || !username || !password || !userId) {
      return res.status(400).json({ message: "Please fill all fields." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const pool = await poolPromise;

    await pool.request()
      .input("name", sql.NVarChar, name)
      .input("username", sql.NVarChar, username)
      .input("password", sql.NVarChar, hashedPassword)
      .input("userId", sql.NVarChar, userId)
      .query(`
        INSERT INTO Users (name, username, password, userId, role)
        VALUES (@name, @username, @password, @userId, 'user')
      `);

    res.json({ message: "Account created successfully." });
  } catch (err) {
    res.status(500).json({ message: "Registration failed.", error: err.message });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const pool = await poolPromise;

    const result = await pool.request()
      .input("username", sql.NVarChar, username)
      .query("SELECT * FROM Users WHERE username = @username");

    const user = result.recordset[0];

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
    res.status(500).json({ message: "Login failed.", error: err.message });
  }
});

app.get("/api/reservations", authenticateToken, async (req, res) => {
  try {
    const pool = await poolPromise;

    const result = await pool.request().query(`
      SELECT 
        Reservations.id,
        Users.name,
        Users.username,
        Reservations.eventName,
        Reservations.venue,
        CONVERT(varchar, Reservations.date, 23) AS date,
        CONVERT(varchar(5), Reservations.startTime, 108) AS startTime,
        CONVERT(varchar(5), Reservations.endTime, 108) AS endTime,
        Reservations.organizationName,
        Reservations.status
      FROM Reservations
      JOIN Users ON Reservations.userId = Users.id
      ORDER BY Reservations.date DESC
    `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ message: "Failed to load reservations.", error: err.message });
  }
});

app.post("/api/reservations", authenticateToken, async (req, res) => {
  try {
    const { eventName, venue, date, startTime, endTime, organizationName } = req.body;

    if (!eventName || !venue || !date || !startTime || !endTime || !organizationName) {
      return res.status(400).json({ message: "Please complete all reservation details." });
    }

    const pool = await poolPromise;

    const conflict = await pool.request()
      .input("venue", sql.NVarChar, venue)
      .input("date", sql.Date, date)
      .input("startTime", sql.Time, startTime)
      .input("endTime", sql.Time, endTime)
      .query(`
        SELECT * FROM Reservations
        WHERE venue = @venue
        AND date = @date
        AND status IN ('Pending', 'Approved')
        AND @startTime < endTime
        AND @endTime > startTime
      `);

    if (conflict.recordset.length > 0) {
      return res.status(409).json({
        message: "Conflict detected. This venue is already reserved during that time range."
      });
    }

    await pool.request()
      .input("userId", sql.Int, req.user.id)
      .input("eventName", sql.NVarChar, eventName)
      .input("venue", sql.NVarChar, venue)
      .input("date", sql.Date, date)
      .input("startTime", sql.Time, startTime)
      .input("endTime", sql.Time, endTime)
      .input("organizationName", sql.NVarChar, organizationName)
      .query(`
        INSERT INTO Reservations
        (userId, eventName, venue, date, startTime, endTime, organizationName, status)
        VALUES
        (@userId, @eventName, @venue, @date, @startTime, @endTime, @organizationName, 'Pending')
      `);

    res.json({ message: "Reservation submitted and is pending approval." });
  } catch (err) {
    res.status(500).json({ message: "Failed to create reservation.", error: err.message });
  }
});

app.put("/api/reservations/:id/approve", authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Admin access only." });
    }

    const pool = await poolPromise;

    await pool.request()
      .input("id", sql.Int, req.params.id)
      .query("UPDATE Reservations SET status = 'Approved' WHERE id = @id");

    res.json({ message: "Reservation approved." });
  } catch (err) {
    res.status(500).json({ message: "Failed to approve reservation.", error: err.message });
  }
});

app.delete("/api/reservations/:id", authenticateToken, async (req, res) => {
  try {
    const pool = await poolPromise;

    const check = await pool.request()
      .input("id", sql.Int, req.params.id)
      .query("SELECT * FROM Reservations WHERE id = @id");

    const reservation = check.recordset[0];

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found." });
    }

    if (req.user.role !== "admin" && reservation.userId !== req.user.id) {
      return res.status(403).json({ message: "You can only delete your own reservation." });
    }

    await pool.request()
      .input("id", sql.Int, req.params.id)
      .query("DELETE FROM Reservations WHERE id = @id");

    res.json({ message: "Reservation deleted." });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete reservation.", error: err.message });
  }
});

app.put("/api/reservations/:id", authenticateToken, async (req, res) => {
  try {
    const { eventName, venue, date, startTime, endTime, organizationName } = req.body;

    if (!eventName || !venue || !date || !startTime || !endTime || !organizationName) {
      return res.status(400).json({ message: "Please complete all reservation details." });
    }

    if (startTime >= endTime) {
      return res.status(400).json({ message: "End time must be later than start time." });
    }

    const pool = await poolPromise;

    const check = await pool.request()
      .input("id", sql.Int, req.params.id)
      .query("SELECT * FROM Reservations WHERE id = @id");

    const reservation = check.recordset[0];

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found." });
    }

    if (req.user.role !== "admin" && reservation.userId !== req.user.id) {
      return res.status(403).json({ message: "You can only edit your own reservation." });
    }

    const conflict = await pool.request()
      .input("id", sql.Int, req.params.id)
      .input("venue", sql.NVarChar, venue)
      .input("date", sql.Date, date)
      .input("startTime", sql.Time, startTime)
      .input("endTime", sql.Time, endTime)
      .query(`
        SELECT * FROM Reservations
        WHERE id != @id
        AND venue = @venue
        AND date = @date
        AND status IN ('Pending', 'Approved')
        AND @startTime < endTime
        AND @endTime > startTime
      `);

    if (conflict.recordset.length > 0) {
      return res.status(409).json({
        message: "Conflict detected. This venue is already reserved during that time range."
      });
    }

    await pool.request()
      .input("id", sql.Int, req.params.id)
      .input("eventName", sql.NVarChar, eventName)
      .input("venue", sql.NVarChar, venue)
      .input("date", sql.Date, date)
      .input("startTime", sql.Time, startTime)
      .input("endTime", sql.Time, endTime)
      .input("organizationName", sql.NVarChar, organizationName)
      .query(`
        UPDATE Reservations
        SET 
          eventName = @eventName,
          venue = @venue,
          date = @date,
          startTime = @startTime,
          endTime = @endTime,
          organizationName = @organizationName,
          status = 'Pending'
        WHERE id = @id
      `);

    res.json({ message: "Reservation updated and set back to Pending." });
  } catch (err) {
    res.status(500).json({ message: "Failed to update reservation.", error: err.message });
  }
});

app.get("/", (req, res) => {
  res.send("XCCA Backend API is running.");
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});