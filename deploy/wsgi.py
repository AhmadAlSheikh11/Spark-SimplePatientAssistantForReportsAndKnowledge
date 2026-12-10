# Deployment entry point: loads the repo app and adds routes for pages
# that are linked from the site but have no route in server.py.
from flask import send_from_directory
from server import app, HTML_DIR

for _name in ("auth_patient", "auth_doctor", "auth_institution"):
    def _view(n=_name):
        return send_from_directory(HTML_DIR, f"{n}.html")
    app.add_url_rule(f"/{_name}", endpoint=_name, view_func=_view)
