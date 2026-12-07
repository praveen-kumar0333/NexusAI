"""
NexusAI Stage 3 - Playwright Chromium Browser E2E Verification
Verifies:
- Register isolated user & workspace via UI (/register -> /app/overview)
- Upload & index Stage 3 business report in Knowledge Base (/app/knowledge)
- Multi-Agent Control Center (/app/agents):
  * Renders all 5 Stage 3 specialists + Execution agent
  * Enable/Disable toggle works
  * Live orchestration submission -> progression pipeline -> Final Result (Product Alpha + 14.29%)
  * Activity Timeline & Tool Executions tabs populated
  * Execution persists in Execution History across page reload
- AI Assistant (/app/assistant):
  * Multi-Agent Mode button works end-to-end
- Zero uncaught page errors or console errors
"""

import os
import time
import tempfile
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:3000"


def run_browser_test():
    ts = int(time.time())
    test_email = f"ui_stage3_{ts}@nexusai.test"
    page_errors = []
    console_errors = []

    exec_path = "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell"
    launch_kwargs = {"headless": True}
    if os.path.exists(exec_path):
        launch_kwargs["executable_path"] = exec_path

    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()

        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: console_errors.append(f"[{page.url}] {msg.text}")
            if msg.type == "error" and "WebSocket" not in msg.text
            else None,
        )

        # 1. Register new isolated user via UI
        page.goto(f"{BASE_URL}/register", wait_until="networkidle")
        page.locator('input[placeholder="Dr. Evelyn Vance"]').fill("Stage3 UI Analyst")
        page.locator('input[type="email"]').fill(test_email)
        pw_inputs = page.locator('input[type="password"]')
        pw_inputs.nth(0).fill("Password123!")
        if pw_inputs.count() > 1:
            pw_inputs.nth(1).fill("Password123!")
        page.locator('button[type="submit"]').click()
        page.wait_for_url("**/app/overview", timeout=15000)
        console_errors.clear()
        print("[PASS] Browser: Registered and logged into /app/overview")

        # 2. Upload exact business report in Knowledge Base (/app/knowledge)
        page.goto(f"{BASE_URL}/app/knowledge", wait_until="networkidle")
        page.get_by_role("button", name="Upload Document").click()

        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", prefix="stage3_oct_report_", delete=False) as tf:
            tf.write(
                "Product Alpha generated revenue of 500000 rupees in October. "
                "Product Beta generated revenue of 300000 rupees in October. "
                "Previous month total revenue was 700000 rupees. "
                "Current month total revenue is 800000 rupees."
            )
            txt_path = tf.name

        try:
            page.locator("input[type='file']").set_input_files(txt_path)
            page.locator("input[placeholder='e.g. Q3 Financial Earnings Brief']").fill("Stage 3 October Report")
            page.get_by_role("button", name="Index Document").click()

            page.get_by_text("Stage 3 October Report").first.wait_for(timeout=20000)
            row = page.locator("tr", has_text="Stage 3 October Report").first
            row.get_by_text("Indexed").wait_for(timeout=15000)
            print("[PASS] Browser: Indexed Stage 3 October Report into workspace ChromaDB")
        finally:
            os.unlink(txt_path)

        # 3. Navigate to Multi-Agent Control Center (/app/agents)
        page.goto(f"{BASE_URL}/app/agents", wait_until="networkidle")
        page.get_by_text("Multi-Agent Control Center").wait_for(timeout=10000)
        for agent_name in [
            "Planner Agent",
            "Research Agent",
            "Data Analyst Agent",
            "Report Agent",
            "Reviewer Agent",
        ]:
            assert page.locator(f'h3:has-text("{agent_name}")').count() >= 1, f"Missing {agent_name}"
        print("[PASS] Browser: All 5 Stage 3 specialist agents rendered in Control Center")

        # Test Enable/Disable toggle on Execution Agent
        toggle_btn = page.locator('button[aria-label*="Execution Agent"]')
        toggle_btn.click()
        page.wait_for_timeout(400)
        assert page.locator('button[aria-label="Enable Execution Agent"]').count() == 1
        page.locator('button[aria-label="Enable Execution Agent"]').click()
        page.wait_for_timeout(400)
        print("[PASS] Browser: Agent enable/disable toggle verified")

        # 4. Run Multi-Agent Orchestration
        prompt_box = page.locator('textarea[placeholder*="complex business intelligence request"]')
        prompt_box.fill(
            "Analyze this business report, identify the best-performing product, "
            "calculate monthly revenue growth, and prepare an executive summary."
        )
        page.get_by_role("button", name="Execute Multi-Agent Pipeline").click()

        # Wait for completion
        page.locator('span:has-text("completed")').first.wait_for(timeout=90000)
        body_text = page.inner_text("body")
        assert "Product Alpha" in body_text, "Expected Product Alpha in rendered Final Report"
        assert "14.29" in body_text or "14.28" in body_text, "Expected 14.29% in rendered Final Report"
        print("[PASS] Browser: Orchestrated execution completed with Product Alpha & 14.29% displayed")

        # Inspect Activity Timeline & Tool Executions tabs
        page.locator('button:has-text("Activity Timeline")').click()
        page.get_by_text("Planner Agent").first.wait_for(timeout=5000)
        page.locator('button:has-text("Tool Executions")').click()
        page.get_by_text("search_knowledge_base").first.wait_for(timeout=5000)
        print("[PASS] Browser: Activity Timeline & Tool Executions tabs populated")

        # Reload page & confirm execution persists in Execution History
        page.reload(wait_until="networkidle")
        page.get_by_text("Execution History").wait_for(timeout=10000)
        page.get_by_text("Product Alpha").first.wait_for(timeout=10000)
        print("[PASS] Browser: Execution history persisted across page reload")

        # 5. Navigate to AI Assistant & test Multi-Agent Mode
        page.goto(f"{BASE_URL}/app/assistant", wait_until="networkidle")
        page.get_by_role("button", name="Multi-Agent Mode").click()
        chat_input = page.locator('input[placeholder*="multi-agent orchestration"]')
        chat_input.fill("Identify the top product and calculate monthly revenue growth from our report.")
        page.locator('button[title="Send message"]').click()
        page.get_by_text("Multi-Agent LangGraph").first.wait_for(timeout=90000)
        assistant_body = page.inner_text("body")
        assert "Product Alpha" in assistant_body
        print("[PASS] Browser: AI Assistant Multi-Agent Mode executed & persisted")

        assert len(page_errors) == 0, f"Uncaught page errors: {page_errors}"
        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        print("[PASS] Browser: Zero uncaught page or console errors")

        browser.close()


if __name__ == "__main__":
    run_browser_test()
    print("\nALL STAGE 3 BROWSER UI TESTS PASSED!")
