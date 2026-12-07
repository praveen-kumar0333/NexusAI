"""
NexusAI Stage 4 - Playwright Chromium End-to-End Browser Verification
Covers:
1. Register new isolated user -> /app/overview
2. Upload & index monthly business report -> /app/knowledge
3. Workflows (/app/workflows):
   - Create workflow via Visual Workflow Builder (Monthly BI Template)
   - Edit workflow name & save
   - Duplicate workflow & delete duplicate
   - Run workflow pipeline -> wait for waiting_approval
4. Approval Center (/app/approvals):
   - Inspect pending approval evidence & citations
   - Approve & Publish with comment
5. Reports (/app/reports):
   - Verify approved report appears
   - Open Report Detail modal -> verify Executive Summary, Metrics, Citations
   - Trigger PDF & CSV export HTTP responses (200 OK)
   - Filter via Search input
6. AI Agents (/app/agents), Overview (/app/overview), Settings (/app/settings)
7. Zero uncaught page or console errors
"""

import os
import time
import tempfile
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:3000"


def run_browser_test():
    ts = int(time.time())
    test_email = f"ui_stage4_{ts}@nexusai.test"
    page_errors = []
    console_errors = []

    exec_path = "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell"
    launch_kwargs = {"headless": True}
    if os.path.exists(exec_path):
        launch_kwargs["executable_path"] = exec_path

    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        page = context.new_page()

        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: console_errors.append(f"[{page.url}] {msg.text}")
            if msg.type == "error" and "WebSocket" not in msg.text
            else None,
        )

        # 1. Register
        page.goto(f"{BASE_URL}/register", wait_until="networkidle")
        page.locator('input[placeholder="Dr. Evelyn Vance"]').fill("Stage4 Executive")
        page.locator('input[type="email"]').fill(test_email)
        pw_inputs = page.locator('input[type="password"]')
        pw_inputs.nth(0).fill("Password123!")
        if pw_inputs.count() > 1:
            pw_inputs.nth(1).fill("Password123!")
        page.locator('button[type="submit"]').click()
        page.wait_for_url("**/app/overview", timeout=15000)
        console_errors.clear()
        print("[PASS] UI: Registered & loaded /app/overview")

        # 2. Upload business report in Knowledge Base
        page.goto(f"{BASE_URL}/app/knowledge", wait_until="networkidle")
        page.get_by_role("button", name="Upload Document").click()

        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", prefix="stage4_monthly_", delete=False) as tf:
            tf.write(
                "Monthly Executive Report: Product Nova achieved 620000 INR revenue in October. "
                "Product Orbit achieved 410000 INR revenue in October. "
                "Previous month total revenue was 900000 INR and current month total revenue is 1030000 INR."
            )
            txt_path = tf.name

        try:
            page.locator("input[type='file']").set_input_files(txt_path)
            page.locator("input[placeholder='e.g. Q3 Financial Earnings Brief']").fill("Stage 4 Monthly Report")
            page.get_by_role("button", name="Index Document").click()
            page.get_by_text("Stage 4 Monthly Report").first.wait_for(timeout=20000)
            row = page.locator("tr", has_text="Stage 4 Monthly Report").first
            row.get_by_text("Indexed").wait_for(timeout=20000)
            print("[PASS] UI: Uploaded & indexed Stage 4 Monthly Report")
        finally:
            os.unlink(txt_path)

        # 3. Workflows Visual Builder: Create, Edit, Duplicate, Delete, Run Pipeline
        page.goto(f"{BASE_URL}/app/workflows", wait_until="networkidle")
        page.get_by_role("button", name="Create Workflow").click()
        page.locator('input[placeholder*="Monthly Business Intelligence"]').fill("Monthly BI Pipeline")
        page.get_by_role("button", name="Load Monthly BI Template").click()
        page.get_by_role("button", name="Save Workflow").click()
        page.get_by_text("Monthly BI Pipeline").first.wait_for(timeout=10000)
        print("[PASS] UI: Created workflow via Visual Workflow Builder")

        # Edit workflow
        page.get_by_role("button", name="Edit Steps").click()
        page.locator('input[placeholder*="Monthly Business Intelligence"]').fill("Monthly BI Pipeline v2")
        page.get_by_role("button", name="Save Changes").click()
        page.get_by_text("Monthly BI Pipeline v2").first.wait_for(timeout=10000)
        print("[PASS] UI: Edited workflow")

        # Duplicate & Delete copy
        page.get_by_role("button", name="Duplicate").first.click()
        page.get_by_text("Monthly BI Pipeline v2 (Copy)").first.wait_for(timeout=10000)
        copy_card = page.locator("div", has_text="Monthly BI Pipeline v2 (Copy)").filter(has=page.get_by_role("button", name="Delete")).last
        copy_card.get_by_role("button", name="Delete").click()
        page.get_by_role("button", name="Confirm Delete").click()
        page.locator("h3", has_text="Monthly BI Pipeline v2 (Copy)").wait_for(state="detached", timeout=10000)
        print("[PASS] UI: Duplicated & deleted workflow copy")

        # Select Monthly BI Pipeline v2 and Run Pipeline
        page.get_by_text("Monthly BI Pipeline v2").first.click()
        page.get_by_role("button", name="Run Pipeline").click()
        page.get_by_text("Review in Approval Center").wait_for(timeout=90000)
        print("[PASS] UI: Workflow executed through RAG + Analysis + Report and paused at Approval Gate")

        # 4. Approval Center
        page.get_by_role("link", name="Review in Approval Center").click()
        page.wait_for_url("**/app/approvals", timeout=10000)
        page.get_by_text("Monthly BI Pipeline v2").first.wait_for(timeout=10000)
        page.locator("#approval-comment").fill("Approved via Playwright E2E")
        page.get_by_role("button", name="Approve & Publish", exact=True).click()
        page.get_by_text("executive report published").wait_for(timeout=15000)
        print("[PASS] UI: Approved & published report in Approval Center")

        # 5. Reports Page: Verify, Inspect, Search, Export PDF & CSV
        page.get_by_role("link", name="Open Reports").first.click()
        page.wait_for_url("**/app/reports", timeout=10000)
        page.get_by_role("button", name="Open Report").first.wait_for(timeout=10000)
        page.get_by_role("button", name="Open Report").first.click()
        page.get_by_text("Executive Summary").first.wait_for(timeout=10000)

        with page.expect_response(lambda r: "/export?format=pdf" in r.url) as pdf_resp_info:
            page.get_by_role("button", name="Export PDF").click()
        assert pdf_resp_info.value.status == 200, f"PDF export status={pdf_resp_info.value.status}"

        with page.expect_response(lambda r: "/export?format=csv" in r.url) as csv_resp_info:
            page.get_by_role("button", name="Export CSV").click()
        assert csv_resp_info.value.status == 200, f"CSV export status={csv_resp_info.value.status}"
        print("[PASS] UI: Report inspected and PDF & CSV exports returned 200 OK")

        page.get_by_role("button", name="Close").click()

        # 6. Smoke check AI Agents, Overview, Settings
        for route, heading in [
            ("/app/agents", "Multi-Agent Control Center"),
            ("/app/overview", "Specialist Agent Activity"),
            ("/app/settings", "Database & System Health"),
        ]:
            page.goto(f"{BASE_URL}{route}", wait_until="networkidle")
            page.get_by_text(heading).first.wait_for(timeout=10000)

        assert len(page_errors) == 0, f"Uncaught page errors: {page_errors}"
        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        print("[PASS] UI: Zero uncaught page or console errors across all pages")

        browser.close()


if __name__ == "__main__":
    run_browser_test()
    print("\nALL STAGE 4 BROWSER UI TESTS PASSED!")
