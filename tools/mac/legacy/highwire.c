// Highwire local game server, macOS arm64. No third-party runtime is required.
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <unistd.h>

#define PORT 49271
#define ORIGIN "http://127.0.0.1:49271/"
#define AUTHORITY "127.0.0.1:49271"
#define WORKERS 12
#define MAX_HEADER 16384
#define MAX_PATH_BYTES 1024
#define SAFE "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_./"

static int site[2];
static int listener;
extern char **environ;

// Game packs have their own compression framing. Sending Content-Encoding
// here would break the explicit DecompressionStream checks in the game.
static const char *media_type(const char *path) {
  static const struct { const char *suffix; const char *type; } table[] = {
    {".js", "text/javascript; charset=utf-8"}, {".mjs", "text/javascript; charset=utf-8"},
    {".html", "text/html; charset=utf-8"}, {".css", "text/css; charset=utf-8"},
    {".json", "application/json"}, {".txt", "text/plain; charset=utf-8"},
    {".svg", "image/svg+xml"}, {".png", "image/png"}, {".jpg", "image/jpeg"},
    {".webp", "image/webp"}, {".woff", "font/woff"}, {".woff2", "font/woff2"},
    {".mp3", "audio/mpeg"}, {".glb", "model/gltf-binary"}, {".wasm", "application/wasm"}
  };
  const char *ext = strrchr(path, '.');
  if (ext) for (size_t i=0; i<sizeof(table)/sizeof(*table); ++i)
    if (!strcasecmp(ext, table[i].suffix)) return table[i].type;
  return "application/octet-stream";
}

// Validate the raw path and resolve each segment relative to a pinned directory
// descriptor. No URL decoding is needed for the packaged asset alphabet.
static int asset(int root, const char *path, struct stat *info) {
  if (root < 0 || !*path || strlen(path) >= MAX_PATH_BYTES || path[strspn(path,SAFE)]) return -1;
  char buffer[MAX_PATH_BYTES];
  strlcpy(buffer,path,sizeof(buffer));
  char *tail=buffer, *segment;
  int dir=root;
  while ((segment=strsep(&tail,"/"))) {
    int fd=-1;
    if (*segment && *segment!='.') {
      int flags=O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK;
      if (tail) flags |= O_DIRECTORY;
      fd=openat(dir,segment,flags);
    }
    if (dir != root) close(dir);
    if (fd<0) return -1;
    if (!tail) {
      if (!fstat(fd,info) && S_ISREG(info->st_mode)) return fd;
      close(fd);
      return -1;
    }
    dir=fd;
  }
  return -1;
}

static bool write_all(int fd, const char *data, size_t size) {
  while(size) {
    ssize_t sent=send(fd,data,size,0);
    if(sent<0 && errno==EINTR)continue;
    if(sent<=0)return false;
    data+=sent;
    size-=(size_t)sent;
  }
  return true;
}

static void fail(int fd,const char *status) {
  char header[256];
  int n=snprintf(header,sizeof(header),"HTTP/1.1 %s\r\nConnection: close\r\n"
    "Content-Length: 0\r\nCache-Control: no-store\r\n\r\n",status);
  if (n>0 && (size_t)n<sizeof(header)) write_all(fd,header,(size_t)n);
}

static bool reply(int fd, char *request, bool last) {
  char *end=strstr(request,"\r\n");
  if(!end) return false;
  *end=0;
  char *line=request, *verb=strsep(&line," "), *url=strsep(&line," ");
  if(!line || !url || url[0]!='/' || strcmp(line,"HTTP/1.1")) {
    fail(fd,"400 Bad Request");
    return false;
  }
  bool head=!strcmp(verb,"HEAD");
  if(!head && strcmp(verb,"GET")) {
    fail(fd,"405 Method Not Allowed");
    return false;
  }
  bool host=false;
  const char *validator=NULL;
  char *field=end+2;
  while ((end=strstr(field,"\r\n")) && end!=field) {
    *end=0;
    char *value=strchr(field,':');
    if(!value) { fail(fd,"400 Bad Request"); return false; }
    *value++=0;
    value+=strspn(value," \t");
    if(!strcasecmp(field,"Host")) {
      if(host || strcmp(value,AUTHORITY)) { fail(fd,"403 Forbidden"); return false; }
      host=true;
    } else if(!strcasecmp(field,"Connection") && !strcasecmp(value,"close")) last=true;
    else if(!strcasecmp(field,"If-None-Match")) validator=value;
    else if(!strcasecmp(field,"Transfer-Encoding") ||
            (!strcasecmp(field,"Content-Length") && strcmp(value,"0"))) {
      fail(fd,"400 Bad Request");
      return false;
    }
    field=end+2;
  }
  if(!host) { fail(fd,"400 Bad Request"); return false; }
  url[strcspn(url,"?")]=0;
  const char *path=url[1] ? url+1 : "index.html";
  struct stat info;
  int file=asset(site[0],path,&info);
  if(file<0)file=asset(site[1],path,&info);
  if(file<0) { fail(fd,"404 Not Found"); return false; }

  char tag[128],header[768];
  snprintf(tag,sizeof(tag),"W/\"%llx-%llx-%lx-%lx\"",
    (unsigned long long)info.st_ino,(unsigned long long)info.st_size,
    (unsigned long)info.st_mtimespec.tv_sec,(unsigned long)info.st_mtimespec.tv_nsec);
  bool cached=validator&&!strcmp(tag,validator);
  int n=snprintf(header,sizeof(header),"HTTP/1.1 %s\r\n"
    "Content-Type: %s\r\nContent-Length: %lld\r\nETag: %s\r\n"
    "Cache-Control: private, no-cache\r\nX-Content-Type-Options: nosniff\r\n"
    "Cross-Origin-Resource-Policy: same-origin\r\n"
    "Content-Security-Policy: frame-ancestors 'none'\r\n"
    "Connection: %s\r\n\r\n",
    cached?"304 Not Modified":"200 OK",media_type(path),(long long)info.st_size,tag,
    last?"close":"keep-alive");
  bool ok=n>0 && (size_t)n<sizeof(header) && write_all(fd,header,(size_t)n);
  if(!head && !cached) {
    off_t sent=0;
    while(ok && sent<info.st_size) {
      off_t count=info.st_size-sent;
      int r=sendfile(file,fd,sent,&count,NULL,0);
      sent+=count;
      if(r<0 && errno==EINTR) continue;
      if(r<0 || count==0) ok=false;
    }
  }
  close(file);
  return ok&&!last;
}

static void serve(int fd) {
  struct timeval timeout={5,0};
  setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&timeout,sizeof(timeout));
  setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&timeout,sizeof(timeout));
  char buffer[MAX_HEADER+1];
  size_t size=0;
  for(int i=0;i<256;i++) {
    buffer[size]=0;
    char *end;
    while(!(end=strstr(buffer,"\r\n\r\n"))) {
      if(size==MAX_HEADER) { fail(fd,"431 Request Header Fields Too Large"); return; }
      ssize_t n=recv(fd,buffer+size,MAX_HEADER-size,0);
      if(n<0 && errno==EINTR)continue;
      if(n<=0 || memchr(buffer+size,0,(size_t)n))return;
      size+=(size_t)n;
      buffer[size]=0;
    }
    size_t consumed=(size_t)(end-buffer)+4;
    if(!reply(fd,buffer,i==255))return;
    size-=consumed;
    memmove(buffer,buffer+consumed,size);
  }
}

static void *worker(void *unused) {
  (void)unused;
  for(;;) {
    int fd=accept(listener,NULL,NULL);
    if(fd<0) { if(errno!=EINTR)usleep(50000); continue; }
    fcntl(fd,F_SETFD,FD_CLOEXEC);
    serve(fd);
    close(fd);
  }
  return NULL;
}

static bool launch(char *args[]) {
  pid_t pid;
  posix_spawnattr_t attrs;
  posix_spawnattr_init(&attrs);
  posix_spawnattr_setflags(&attrs,POSIX_SPAWN_CLOEXEC_DEFAULT);
  int code=posix_spawn(&pid,"/usr/bin/open",NULL,&attrs,args,environ);
  posix_spawnattr_destroy(&attrs);
  if(code)return false;
  int status=0;
  while(waitpid(pid,&status,0)<0) if(errno!=EINTR)return false;
  return WIFEXITED(status)&&WEXITSTATUS(status)==0;
}

static void open_browser(void) {
  char *chrome[]={"open","-na","Google Chrome","--args","--app=" ORIGIN,NULL};
  char *safari[]={"open","-b","com.apple.Safari",ORIGIN,NULL};
  if(access("/Applications/Google Chrome.app",F_OK)==0 && launch(chrome))return;
  if(!launch(safari))fprintf(stderr,"Open " ORIGIN " in your browser to play.\n");
}

int main(int argc,char **argv) {
  bool headless=argc==2&&!strcmp(argv[1],"--no-open");
  if(argc>1&&!headless){fprintf(stderr,"Usage: highwire-arm64 [--no-open]\n");return 2;}
  signal(SIGPIPE,SIG_IGN);
  site[0]=open("dist",O_RDONLY|O_DIRECTORY|O_CLOEXEC|O_NOFOLLOW);
  site[1]=open("public",O_RDONLY|O_DIRECTORY|O_CLOEXEC|O_NOFOLLOW);
  struct stat info;
  int entry=asset(site[0],"index.html",&info);
  if(entry<0||site[1]<0){
    fprintf(stderr,"Game files missing. Keep dist, public and tools together with the launcher.\n");
    return 1;
  }
  close(entry);
  listener=socket(AF_INET,SOCK_STREAM,0);
  if(listener<0){perror("Local socket");return 1;}
  fcntl(listener,F_SETFD,FD_CLOEXEC);
  int reuse=1;
  setsockopt(listener,SOL_SOCKET,SO_REUSEADDR,&reuse,sizeof(reuse));
  struct sockaddr_in address={.sin_len=sizeof(address),.sin_family=AF_INET,
     .sin_port=htons(PORT),.sin_addr.s_addr=htonl(INADDR_LOOPBACK)};
  if(bind(listener,(struct sockaddr *)&address,sizeof(address))<0){
    if(errno==EADDRINUSE) {
      fprintf(stderr,"Port %d is in use. If Highwire is already running, return to its window.\n"
        "Otherwise stop the app using that port, then try again.\n",PORT);
      return 3;
    }
    perror("Local connection");
    return 1;
  }
  if(listen(listener,64)<0){perror("Local connection");return 1;}
  for(int i=0;i<WORKERS;i++){
    pthread_t thread;
    if(pthread_create(&thread,NULL,worker,NULL)){
      fprintf(stderr,"Could not start game server.\n");
      return 1;
    }
    pthread_detach(thread);
  }
  printf("\n  HIGHWIRE   •   " ORIGIN "\n\n"
         "  Keep this Terminal window open while playing.\n"
         "  Progress is stored in the current browser profile.\n"
         "  After playing, return here and press Return or Control-C to stop.\n\n");
  fflush(stdout);
  if(!headless)open_browser();
  if(!headless && isatty(STDIN_FILENO)) {
    (void)getchar();
    puts("Highwire stopped.");
    return 0;
  }
  for(;;)pause();
}
