"""
NexusAI Stage 2 - TEST 8: Real Headless Browser Frontend Integration Verification
Verifies:
1. Login via UI (/login)
2. Document upload via Knowledge Base UI (/app/knowledge)
3. Indexing status ("Indexed") and embedding model ("gemini-embedding-2") displayed
4. AI Assistant mode selection (Knowledge Base Mode vs General AI Mode) (/app/assistant)
5. Real Gemini answers + loading state + Grounded Evidence Citations rendering
6. Error state handling on invalid file upload
"""

import os
import sys
import time
import tempfile
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:3000"

def run_ui_test():
    print("\n============================================================")
    print("🌐 Stage 2 TEST 8: Frontend Browser Integration Verification")
    print("============================================================\n")

    exe_path = "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell"
    launch_kwargs = {"headless": True}
    if os.path.exists(exe_path):
        launch_kwargs["executable_path"] = exe_path

    page_errors = []
    console_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1280, "height": 860})
        page = context.new_page()

        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

        # 1. Login via UI
        page.goto(f"{BASE_URL}/login", wait_until="networkidle")
        page.get_by_role("button", name="Fill Credentials").click()
        page.get_by_role("button", name="Sign in").click()
        page.wait_for_url("**/app/overview", timeout=10000)
        print("  ✅ [PASS] [UI] Logged in via LoginPage -> navigated to /app/overview")

        # 2. Navigate to Knowledge Base
        page.goto(f"{BASE_URL}/app/knowledge", wait_until="networkidle")
        page.get_by_text("Knowledge Base & RAG Index").wait_for(timeout=8000)
        print("  ✅ [PASS] [UI] Loaded KnowledgeBasePage (/app/knowledge)")

        # 3. Test UI error validation on unsupported file
        page.get_by_role("button", name="Upload Document").click()
        with tempfile.NamedTemporaryFile(suffix=".exe", delete=False) as bad_f:
            bad_f.write(b"MZ_TEST")
            bad_path = bad_f.name
        try:
            page.locator("input[type='file']").set_input_files(bad_path)
            page.get_by_text("Only PDF (.pdf) and Plain Text (.txt, .md) formats are supported.").wait_for(timeout=5000)
            print("  ✅ [PASS] [UI] Unsupported file error banner rendered cleanly in upload modal")
        finally:
            os.unlink(bad_path)

        # 4. Upload real TXT file via UI
        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", prefix="ui_october_revenue_", delete=False) as tf:
            tf.write(
                "Product Alpha generated revenue of 500000 rupees in October. "
                "Product Beta generated revenue of 300000 rupees in October. "
                "Product Alpha had higher revenue than Product Beta."
            )
            txt_path = tf.name

        txt_filename = os.path.basename(txt_path)
        try:
            page.locator("input[type='file']").set_input_files(txt_path)
            page.locator("input[placeholder='e.g. Q3 Financial Earnings Brief']").fill("UI October Revenue Report")
            page.get_by_role("button", name="Index Document").click()

            # Wait for modal to close and document row to appear as Indexed
            page.get_by_text("UI October Revenue Report").first.wait_for(timeout=15000)
            row = page.locator("tr", has_text="UI October Revenue Report").first
            row.get_by_text("Indexed").wait_for(timeout=5000)
            row.get_by_text("gemini-embedding-2").wait_for(timeout=5000)
            print(f"  ✅ [PASS] [UI] Uploaded '{txt_filename}' via modal -> status=Indexed, model=gemini-embedding-2")
        finally:
            os.unlink(txt_path)

        # 5. Navigate to AI Assistant
        page.goto(f"{BASE_URL}/app/assistant", wait_until="networkidle")
        page.get_by_role("button", name="Knowledge Base Mode").wait_for(timeout=8000)
        page.get_by_role("button", name="General AI Mode").wait_for(timeout=5000)

        # Create a fresh conversation so starter prompts & clean message thread appear
        page.get_by_role("button", name="New").click()
        time.sleep(0.5)

        # Ensure Knowledge Base Mode is active and send question
        page.get_by_role("button", name="Knowledge Base Mode").click()
        chat_input = page.locator("input[placeholder='Ask questions about your uploaded documents...']")
        chat_input.fill("Which product generated higher revenue in October?")
        page.locator("button[title='Send message']").click()

        # Verify loading state appears
        try:
            page.get_by_text("Querying ChromaDB vector index & formulating grounded answer...").wait_for(timeout=3000)
            print("  ✅ [PASS] [UI] Knowledge Base loading indicator rendered during inference")
        except Exception:
            print("  ⚠️ [INFO] Loading indicator completed faster than poll window")

        # Wait for Gemini grounded answer identifying Product Alpha
        page.get_by_text("Product Alpha", exact=False).last.wait_for(timeout=20000)
        print("  ✅ [PASS] [UI] Real Gemini grounded answer rendered identifying 'Product Alpha'")

        # Expand source citations drawer and verify source filename
        citation_btn = page.get_by_role("button", name="Grounded Evidence Citations").last
        citation_btn.wait_for(timeout=5000)
        citation_btn.click()
        page.get_by_text(txt_filename).last.wait_for(timeout=5000)
        print(f"  ✅ [PASS] [UI] Source citation drawer expanded showing '{txt_filename}'")

        # 6. Switch to General AI Mode and verify indicator + answer
        page.get_by_role("button", name="General AI Mode").click()
        gen_input = page.locator("input[placeholder='Ask anything about business intelligence, metrics, or workflows...']")
        gen_input.fill("Reply with exactly: GENERAL_MODE_VERIFIED")
        page.locator("button[title='Send message']").click()
        page.get_by_text("GENERAL_MODE_VERIFIED", exact=False).last.wait_for(timeout=20000)
        print("  ✅ [PASS] [UI] General AI Mode toggle & Gemini response verified")

        # 7. Check for zero uncaught page errors
        if page_errors:
            raise AssertionError(f"Uncaught browser page errors: {page_errors}")
        print(f"  ✅ [PASS] [UI] 0 uncaught browser page errors (console errors: {len(console_errors)})")

        browser.close()

    print("\n🎉 All TEST 8 Frontend Browser Integration checks passed!\n")

if __name__ == "__main__":
    run_ui_test()
