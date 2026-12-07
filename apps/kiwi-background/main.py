"""Windows GUI for offline image cutouts."""
from __future__ import annotations

import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import colorchooser, filedialog, messagebox, ttk
import uuid

if "--worker" in sys.argv:
    from engine import worker
    raise SystemExit(worker())

from PIL import Image, ImageDraw, ImageTk
from engine import UserError, cleanup_temporary, read_image


class App:
    def __init__(self, window):
        self.window = window
        window.title("きうい背景消し")
        window.geometry("1080x780")
        window.minsize(940, 720)
        window.configure(bg="#f3f6f1")
        window.protocol("WM_DELETE_WINDOW", self.close)
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("TFrame", background="#f3f6f1")
        style.configure("TLabel", background="#f3f6f1", font=("Yu Gothic UI", 11))
        style.configure("TButton", font=("Yu Gothic UI", 11), padding=(12, 7))
        style.configure("TCheckbutton", background="#f3f6f1", font=("Yu Gothic UI", 11))
        style.configure("TRadiobutton", background="#f3f6f1", font=("Yu Gothic UI", 11))
        self.files = []
        self.outputs = []
        self.process = None
        self.events = queue.Queue()
        self.photos = []
        self.job = ""
        self.output_folder = None
        self.finished = False
        self.mode = tk.StringVar(value="透明PNG")
        self.color = tk.StringVar(value="#FFFFFF")
        self.crisp = tk.BooleanVar(value=False)
        self.crop = tk.BooleanVar(value=False)
        self.status = tk.StringVar(value="画像を選ぶところから始めましょう。画像は外部へ送信しません。")
        body = ttk.Frame(window, padding=22)
        body.pack(fill="both", expand=True)
        ttk.Label(body, text="きうい背景消し", font=("Yu Gothic UI", 23, "bold")).pack(anchor="w")
        ttk.Label(body, text="写真から主役を切り抜いて、透明PNGに。ネット接続なしで使えます。").pack(anchor="w", pady=(3, 16))
        controls = ttk.Frame(body)
        controls.pack(fill="x")
        self.pick = ttk.Button(controls, text="画像を選ぶ（複数OK）", command=self.choose)
        self.pick.pack(side="left")
        self.chosen = ttk.Label(controls, text="未選択")
        self.chosen.pack(side="left", padx=16)
        settings = ttk.Frame(body)
        settings.pack(fill="x", pady=12)
        ttk.Label(settings, text="保存する画像").pack(side="left")
        self.mode_box = ttk.Combobox(settings, values=["透明PNG", "背景に色を付ける", "白黒マスク"], textvariable=self.mode, state="readonly", width=19, font=("Yu Gothic UI", 11))
        self.mode_box.pack(side="left", padx=10)
        self.color_button = ttk.Button(settings, text="背景色を選ぶ", command=self.choose_color)
        self.color_button.pack(side="left")
        self.color_label = ttk.Label(settings, textvariable=self.color)
        self.color_label.pack(side="left", padx=8)
        options = ttk.Frame(body)
        options.pack(fill="x", pady=(0, 12))
        self.crisp_check = ttk.Checkbutton(options, text="輪郭をくっきりさせる", variable=self.crisp)
        self.crisp_check.pack(side="left")
        self.crop_check = ttk.Checkbutton(options, text="透明な余白を切り詰める", variable=self.crop)
        self.crop_check.pack(side="left", padx=20)
        previews = ttk.Frame(body)
        previews.pack(fill="both", expand=True)
        self.canvases = []
        for title in ["もとの画像", "できあがり"]:
            panel = ttk.Frame(previews)
            panel.pack(side="left", fill="both", expand=True, padx=4)
            ttk.Label(panel, text=title, font=("Yu Gothic UI", 12, "bold")).pack(anchor="w", pady=5)
            canvas = tk.Canvas(panel, bg="#e5eae1", width=470, height=280, highlightthickness=0)
            canvas.pack(fill="both", expand=True)
            self.canvases.append(canvas)
        row = ttk.Frame(body)
        row.pack(fill="x", pady=(14, 8))
        self.start_button = ttk.Button(row, text="背景を消して保存", command=self.start, state="disabled")
        self.start_button.pack(side="left")
        self.stop_button = ttk.Button(row, text="中止する", command=self.cancel, state="disabled")
        self.stop_button.pack(side="left", padx=8)
        self.open_button = ttk.Button(row, text="保存先を開く", command=self.open_folder, state="disabled")
        self.open_button.pack(side="right")
        self.progress = ttk.Progressbar(body, mode="determinate")
        self.progress.pack(fill="x", pady=4)
        ttk.Label(body, textvariable=self.status, wraplength=980).pack(anchor="w", pady=5)
        ttk.Label(body, text="軽量モデルを使用。髪・透明な物・複雑な背景はきれいに抜けないことがあります。\n元画像は変更せず、同名の保存画像も上書きしません。処理済みの画像は中止後も残ります。", foreground="#52614f").pack(anchor="w", pady=(8, 0))
        self.window.after(100, self.poll)

    def preview(self, image, index):
        canvas = self.canvases[index]
        width, height = max(400, canvas.winfo_width()), max(250, canvas.winfo_height())
        image = image.convert("RGBA")
        image.thumbnail((width - 24, height - 24))
        board = Image.new("RGBA", image.size, "#f8faf6")
        draw = ImageDraw.Draw(board)
        for y in range(0, image.height, 18):
            for x in range(0, image.width, 18):
                if (x // 18 + y // 18) % 2:
                    draw.rectangle((x, y, x + 17, y + 17), fill="#dbe3d5")
        photo = ImageTk.PhotoImage(Image.alpha_composite(board, image))
        while len(self.photos) <= index:
            self.photos.append(None)
        self.photos[index] = photo
        canvas.delete("all")
        canvas.create_image(width // 2, height // 2, image=photo)

    def choose(self):
        paths = filedialog.askopenfilenames(title="背景を消したい画像を選ぶ", filetypes=[("画像", "*.png *.jpg *.jpeg *.webp *.bmp")])
        if not paths:
            return
        if len(paths) > 100:
            messagebox.showerror("画像の枚数", "一度に100枚まで選べます。")
            return
        try:
            image = read_image(Path(paths[0]))
        except UserError as error:
            messagebox.showerror("画像の確認", str(error))
            return
        self.files = list(paths)
        self.outputs = []
        self.canvases[1].delete("all")
        self.chosen.configure(text=f"{len(paths)}枚を選択")
        self.preview(image, 0)
        self.start_button.configure(state="normal")
        self.open_button.configure(state="disabled")
        self.status.set("保存方法を選び、「背景を消して保存」を押してください。")

    def choose_color(self):
        value = colorchooser.askcolor(self.color.get(), title="背景色")[1]
        if value:
            self.color.set(value.upper())
            self.mode.set("背景に色を付ける")

    def set_busy(self, busy):
        for button in [self.pick, self.start_button, self.color_button, self.crisp_check, self.crop_check]:
            button.configure(state="disabled" if busy else "normal")
        self.mode_box.configure(state="disabled" if busy else "readonly")
        self.stop_button.configure(state="normal" if busy else "disabled")

    def start(self):
        if self.process is not None or not self.files:
            return
        folder = filedialog.askdirectory(title="PNGの保存先を選ぶ")
        if not folder:
            return
        self.output_folder = Path(folder)
        self.job = uuid.uuid4().hex
        self.outputs = []
        self.finished = False
        self.progress.configure(maximum=len(self.files), value=0)
        self.set_busy(True)
        self.open_button.configure(state="disabled")
        self.canvases[1].delete("all")
        self.status.set("準備しています。初回の読み込みには少し時間がかかります。")
        payload = {"files": self.files, "folder": folder, "job": self.job,
                   "mode": {"透明PNG": "transparent", "背景に色を付ける": "color", "白黒マスク": "mask"}[self.mode.get()],
                   "color": self.color.get(), "crisp": self.crisp.get(), "crop": self.crop.get()}
        command = [str(Path(sys.executable).with_name("KiwiBackgroundWorker.exe")), "--worker"] if getattr(sys, "frozen", False) else [sys.executable, str(Path(__file__).resolve()), "--worker"]
        try:
            self.process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                            text=True, encoding="utf-8", shell=False, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            self.process.stdin.write(json.dumps(payload, ensure_ascii=True) + "\n")
            self.process.stdin.close()
            process, job = self.process, self.job
            def receive():
                try:
                    for line in process.stdout:
                        self.events.put((job, json.loads(line)))
                except (OSError, ValueError):
                    self.events.put((job, {"type": "error", "message": "処理の応答を読み取れませんでした。"}))
                finally:
                    process.stdout.close()
                    process.wait()
                    self.events.put((job, {"type": "exited"}))
            threading.Thread(target=receive, daemon=True).start()
        except OSError:
            self.process = None
            self.set_busy(False)
            self.status.set("処理を開始できませんでした。ZIPを展開し直してください。")

    def poll(self):
        while not self.events.empty():
            job, event = self.events.get_nowait()
            if job != self.job:
                continue
            kind = event.get("type")
            if kind == "loading":
                self.status.set("モデルを読み込んでいます。画像はこのPCだけで処理します。")
            elif kind == "saved":
                self.outputs.append(Path(event["path"]))
                self.progress.configure(value=event["index"] + 1)
                try:
                    self.preview(read_image(Path(self.files[event["index"]])), 0)
                    self.preview(read_image(Path(event["path"])), 1)
                except UserError:
                    pass
                self.status.set(f"{event['index'] + 1} / {len(self.files)}枚を処理しました。PNGで保存しました。")
                self.open_button.configure(state="normal")
            elif kind == "failed":
                self.progress.configure(value=event["index"] + 1)
                self.status.set(f"{event['index'] + 1}枚目を保存できませんでした。" + event["message"])
            elif kind == "error":
                self.finished = True
                self.status.set(event["message"])
            elif kind == "done":
                self.finished = True
                self.status.set(f"完了しました。{len(self.files)}枚中{len(self.outputs)}枚を保存しました。")
            elif kind == "exited":
                self.process = None
                self.set_busy(False)
                cleanup_temporary(self.output_folder, self.job)
                if not self.finished:
                    self.status.set(f"処理を中止しました。保存済みの{len(self.outputs)}枚はそのまま残ります。")
        self.window.after(100, self.poll)

    def cancel(self):
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            self.stop_button.configure(state="disabled")
            self.status.set("中止しています。")

    def open_folder(self):
        if self.outputs and self.output_folder and self.output_folder.is_dir():
            os.startfile(self.output_folder)

    def close(self):
        if self.process is not None:
            self.cancel()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
            cleanup_temporary(self.output_folder, self.job)
        self.window.destroy()


if __name__ == "__main__":
    window = tk.Tk()
    App(window)
    window.mainloop()
