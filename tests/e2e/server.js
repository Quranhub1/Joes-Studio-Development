const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../..");
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".woff2":"font/woff2",".ttf":"font/ttf"};
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
 const requestPath=pathname==="/" ? "/index.html" : pathname;
 const target=path.resolve(root,"."+requestPath);
 if(target!==root&&!target.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 fs.readFile(target,(err,data)=>{
  if(err){res.writeHead(404,{"Cache-Control":"no-store"}).end("Not found: "+requestPath);return;}
  res.writeHead(200,{"Content-Type":types[path.extname(target)]||"application/octet-stream","Cache-Control":"no-store"});
  res.end(data);
 });
});
server.on("error",error=>{process.stderr.write(error.stack||String(error));process.exitCode=1;});
server.listen(0,"127.0.0.1",()=>process.stdout.write("Joes Studio E2E server ready at http://127.0.0.1:"+server.address().port+"\n"));
process.on("SIGTERM",()=>server.close(()=>process.exit(0)));
