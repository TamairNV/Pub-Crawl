
from flask import Flask, current_app, request, render_template
from werkzeug.middleware.proxy_fix import ProxyFix

from flask_talisman import Talisman



import dotenv
dotenv.load_dotenv()

from .config import Config

from flask_cors import CORS

def create_app():
  app = Flask(__name__)
  app.config.from_object(Config)
  app.config['MAX_CONTENT_LENGTH'] = 6000 * 1024 * 1024
  app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

  CORS(app, origins=["http://localhost:4200"])
  Talisman(app,
           force_https=False,
           session_cookie_secure=Config.SESSION_COOKIE_SECURE,
           strict_transport_security=False,
           content_security_policy={
             'default-src': "'self'",
             'script-src': [
               "'self'",
               "'unsafe-inline'",
               "https://cdnjs.cloudflare.com",
               "https://cdn.jsdelivr.net"
             ],
             'style-src': ["'self'", "'unsafe-inline'"],
             'img-src': ["'self'", "data:"],
             'connect-src': ["'self'", "api.spotify.com"]
           }
           )

  from .mini_events_manager import ensure_mini_events_schema
  ensure_mini_events_schema()

  from .security import csrf_check
  app.before_request(csrf_check)
  from .plans import lock_guard
  app.before_request(lock_guard)
  if len(Config.SECRET_KEY) < 32:
    app.logger.warning("SECRET_KEY is shorter than 32 characters; use a long random value (openssl rand -hex 32)")

  from .routes import main


  app.register_blueprint(main)

  from .join import join
  from .setup_wizard import wizard
  from .access_codes import access_codes
  from .recap import recap
  app.register_blueprint(recap)
  app.register_blueprint(access_codes)
  app.register_blueprint(wizard)
  app.register_blueprint(join)

  from .usage import usage
  app.register_blueprint(usage)
  from .payments import payments
  app.register_blueprint(payments)
  from .media import media
  app.register_blueprint(media)
  from .golf import golf
  app.register_blueprint(golf)
  from .welfare import welfare
  app.register_blueprint(welfare)
  from .missions import missions
  app.register_blueprint(missions)
  from .route import route
  app.register_blueprint(route)
  from .hunt import hunt
  app.register_blueprint(hunt)
  from .push import push
  app.register_blueprint(push)
  from .hunt_routes import hunt_routes
  app.register_blueprint(hunt_routes)
  from .owner_console import owner_console
  app.register_blueprint(owner_console)
  from .lobby import lobby
  app.register_blueprint(lobby)

  @app.after_request
  def set_security_headers(response):
    response.headers['CSP'] = (
      "default-src 'self'; "
      "script-src 'self'; "
      "style-src 'self'; "
      "img-src 'self' data:; "
      "font-src 'self'; "
      "frame-ancestors 'none';"
    )
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Permissions-Policy'] = 'geolocation=(), microphone=(), camera=()'
    return response

  @app.errorhandler(400)
  def bad_reqeust_400(error):
    current_app.logger.warning("Bad Request: %s %s", request.path, getattr(error, 'description', ''))
    return render_template('errors/400.html'), 400

  @app.errorhandler(403)
  def forbidden_403(error):
    current_app.logger.warning("Forbidden: %s from %s -- %s", request.path, request.remote_addr,
                               getattr(error, 'description', ''))
    return render_template('errors/403.html'), 403

  @app.errorhandler(404)
  def page_not_found_404(error):
    current_app.logger.info("Not Found: %s %s", request.path, request.remote_addr)
    return render_template('errors/404.html'), 404

  @app.errorhandler(500)
  def internal_server_error_500(error):
    current_app.logger.warning("Internal Server Error: %s", request.path)
    return render_template('errors/500.html'), 500

  @app.errorhandler(Exception)
  def handle_unexpected_error(error):
    from werkzeug.exceptions import HTTPException
    if isinstance(error, HTTPException):
      return error
    current_app.logger.warning("Unexpected error: %s", error)
    return render_template('errors/500.html'), 500


  return app
