const express = require("express");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");
const session = require("express-session");

const app = express();

const PORT = process.env.PORT || 3000;

const db = new Database(
    process.env.DATABASE_PATH || "permits.db"
);

db.exec(`
    CREATE TABLE IF NOT EXISTS permits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id TEXT UNIQUE NOT NULL,
        applicant_name TEXT NOT NULL,
        permit_type TEXT NOT NULL,
        status TEXT NOT NULL,
        issue_date TEXT NOT NULL,
        expiry_date TEXT
    )
`);

app.use(express.json());

app.set("trust proxy", 1);

app.use(
    session({
        secret:
            process.env.SESSION_SECRET ||
            "PermitHub-local-development-secret",
        resave: false,
        saveUninitialized: false,
        proxy: true,
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax"
        }
    })
);

app.use(
    express.static(
        path.join(__dirname, "public")
    )
);

const ADMIN_USERNAME =
    process.env.ADMIN_USERNAME || "admin";

const ADMIN_PASSWORD =
    process.env.ADMIN_PASSWORD || "PermitHub123!";


function requireAdmin(req, res, next) {

    if (!req.session.isAdmin) {
        return res.status(401).json({
            error: "Admin login required."
        });
    }

    next();
}


function generateDocumentId() {

    return (
        "PH-" +
        crypto
            .randomBytes(5)
            .toString("hex")
            .toUpperCase()
    );
}


// -------------------------
// Admin Login
// -------------------------

app.post("/api/login", (req, res) => {

    const {
        username,
        password
    } = req.body;

    if (
        username === ADMIN_USERNAME &&
        password === ADMIN_PASSWORD
    ) {

        req.session.isAdmin = true;

        return res.json({
            success: true
        });
    }

    res.status(401).json({
        error: "Invalid username or password."
    });
});


// -------------------------
// Check Session
// -------------------------

app.get("/api/session", (req, res) => {

    res.json({
        loggedIn: Boolean(req.session.isAdmin)
    });
});


// -------------------------
// Logout
// -------------------------

app.post("/api/logout", (req, res) => {

    req.session.destroy(() => {

        res.json({
            success: true
        });

    });
});


// -------------------------
// Create Permit
// -------------------------

app.post(
    "/api/permits",
    requireAdmin,
    (req, res) => {

        const {
            applicant_name,
            permit_type,
            expiry_date
        } = req.body;

        if (
            !applicant_name ||
            !permit_type
        ) {

            return res.status(400).json({
                error:
                    "Applicant name and permit type are required."
            });
        }

        const document_id =
            generateDocumentId();

        const issue_date =
            new Date()
                .toISOString()
                .split("T")[0];

        const statement = db.prepare(`
            INSERT INTO permits
            (
                document_id,
                applicant_name,
                permit_type,
                status,
                issue_date,
                expiry_date
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        statement.run(
            document_id,
            applicant_name,
            permit_type,
            "Approved",
            issue_date,
            expiry_date || null
        );

        res.json({
            success: true,
            document_id
        });
    }
);


// -------------------------
// Get All Permits
// -------------------------

app.get(
    "/api/permits",
    requireAdmin,
    (req, res) => {

        const permits = db.prepare(`
            SELECT
                document_id,
                applicant_name,
                permit_type,
                status,
                issue_date,
                expiry_date
            FROM permits
            ORDER BY id DESC
        `).all();

        res.json(permits);
    }
);


// -------------------------
// Delete Permit
// -------------------------

app.delete(
    "/api/permits/:documentId",
    requireAdmin,
    (req, res) => {

        const result = db.prepare(`
            DELETE FROM permits
            WHERE document_id = ?
        `).run(
            req.params.documentId
        );

        if (result.changes === 0) {

            return res.status(404).json({
                error: "Record not found."
            });
        }

        res.json({
            success: true
        });
    }
);


// -------------------------
// Update Permit
// -------------------------

app.put(
    "/api/permits/:documentId",
    requireAdmin,
    (req, res) => {

        const {
            applicant_name,
            permit_type,
            status,
            expiry_date
        } = req.body;

        if (
            !applicant_name ||
            !permit_type ||
            !status
        ) {

            return res.status(400).json({
                error:
                    "Applicant name, permit type, and status are required."
            });
        }

        const result = db.prepare(`
            UPDATE permits
            SET
                applicant_name = ?,
                permit_type = ?,
                status = ?,
                expiry_date = ?
            WHERE document_id = ?
        `).run(
            applicant_name,
            permit_type,
            status,
            expiry_date || null,
            req.params.documentId
        );

        if (result.changes === 0) {

            return res.status(404).json({
                error: "Record not found."
            });
        }

        res.json({
            success: true
        });
    }
);


// -------------------------
// Public Permit API
// -------------------------

app.get(
    "/api/permits/:documentId",
    (req, res) => {

        const permit = db.prepare(`
            SELECT *
            FROM permits
            WHERE document_id = ?
        `).get(
            req.params.documentId
        );

        if (!permit) {

            return res.status(404).json({
                error: "Document not found."
            });
        }

        res.json(permit);
    }
);


// -------------------------
// Public Verification Page
// -------------------------

app.get(
    "/permit/:documentId",
    (req, res) => {

        res.sendFile(
            path.join(
                __dirname,
                "public",
                "permit.html"
            )
        );
    }
);


// -------------------------
// Start Server
// -------------------------

app.listen(
    PORT,
    () => {

        console.log(
            `PermitHub is running on port ${PORT}`
        );

    }
);
